import {
  DAY_MS,
  PLAN_DAYS,
  TRIAL_HOURS,
  computeAccountStatus,
  creditAccountFromPayment,
  ensureAuthAndTrialSchema,
  ensureTelemetryTable,
  extendAccountPlan,
  generateVoucherCode,
  handleOptions,
  isAdminAuthorized,
  jsonResponse,
  normalizePlatformLabel,
  randomId,
  resolveEffectiveMaxDevices,
  resolvePlanPricing,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

function enrichAccount(a, now) {
  const st = computeAccountStatus(a, now);
    return {
    ...a,
    max_devices: resolveEffectiveMaxDevices(a),
    effective_status: st.effectiveStatus,
    playable: st.playable,
    trial_started: st.trialStarted,
    trial_pending: st.trialPending,
    trial_already_claimed: st.trialAlreadyClaimed,
    hours_left: st.hoursLeft,
    mins_left: st.minsLeft,
    days_left: st.daysLeft,
  };
}

function groupPendingPayments(rows) {
  const groups = [];
  const WINDOW_MS = 10 * 60 * 1000;
  for (const p of rows || []) {
    const accKey = String(p.account_id || p.license_id || p.account_code || "");
    const planKey = String(p.plan || "family").toLowerCase();
    const amt = Number(p.amount_ron || 0);
    const createdAt = Number(p.created_at || 0);

    const existing = groups.find(
      (g) =>
        g._accKey === accKey &&
        g._planKey === planKey &&
        g._amt === amt &&
        Math.abs(g.created_at - createdAt) <= WINDOW_MS
    );

    if (existing) {
      existing.payment_ids.push(p.id);
      existing.duplicate_count += 1;
      if (createdAt > existing.created_at) {
        existing.id = p.id;
        existing.created_at = createdAt;
        if (p.note) existing.note = p.note;
      }
    } else {
      groups.push({
        ...p,
        payment_ids: [p.id],
        duplicate_count: 1,
        _accKey: accKey,
        _planKey: planKey,
        _amt: amt,
      });
    }
  }
  return groups.map(({ _accKey, _planKey, _amt, ...rest }) => rest);
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!isAdminAuthorized(request, env)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  await ensureAuthAndTrialSchema(env.DB);
  const url = new URL(request.url);
  const action = String(url.searchParams.get("action") || "").trim();
  const now = Date.now();

  if (action === "cleanup_ghost_trials_preview") {
    const olderThan7d = now - 7 * DAY_MS;
    const inactive48h = now - 48 * 3600 * 1000;
    const rowsRes = await env.DB
      .prepare(
        `SELECT a.id, a.account_code, a.identifier, a.email, a.plan, a.status, a.created_at, a.last_seen_at,
                COALESCE(cs.vod_progress_json, '[]') AS vod_progress_json
         FROM accounts a
         LEFT JOIN cloud_sync cs ON cs.account_id = a.id
         WHERE a.plan = 'trial'
           AND a.trial_started_at IS NULL
           AND a.status IN ('trial', 'trial_pending')
           AND a.created_at < ?
           AND COALESCE(a.last_seen_at, a.created_at) < ?
           AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.account_id = a.id OR p.license_id = a.id)
           AND NOT EXISTS (SELECT 1 FROM activation_codes ac WHERE ac.used_by_account_id = a.id OR ac.used_by_license_id = a.id)
         ORDER BY a.created_at ASC
         LIMIT 500`
      )
      .bind(olderThan7d, inactive48h)
      .all();

    const candidates = (rowsRes.results || []).filter((r) => {
      const vp = String(r.vod_progress_json || "[]").trim();
      return vp === "" || vp === "[]" || vp === "null";
    }).map(({ vod_progress_json, ...rest }) => rest);

    return jsonResponse({
      ok: true,
      count: candidates.length,
      cutoff_created_at: olderThan7d,
      cutoff_last_seen_at: inactive48h,
      candidates,
    });
  }

  if (action === "account_details") {
    const accountId = String(url.searchParams.get("account_id") || "").trim();
    if (!accountId) return jsonResponse({ error: "account_id lipsă" }, 400);
    const acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(accountId).first();
    if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);

    await ensureTelemetryTable(env.DB);

    const [devRes, payRes] = await Promise.all([
      env.DB
        .prepare(
          `SELECT d.*, t.device_model, t.platform, t.app_version, t.current_stream, t.last_ip, t.last_seen_at AS telemetry_seen_at
           FROM account_devices d
           LEFT JOIN device_telemetry t ON t.device_id = d.device_id AND t.account_id = d.account_id
           WHERE d.account_id = ? AND d.client_type != 'web' AND d.device_id NOT LIKE 'WEB-%'
           ORDER BY COALESCE(t.last_seen_at, d.last_seen_at) DESC`
        )
        .bind(accountId)
        .all(),
      env.DB
        .prepare(
          "SELECT * FROM payments WHERE account_id = ? OR license_id = ? ORDER BY created_at DESC LIMIT 25"
        )
        .bind(accountId, accountId)
        .all(),
    ]);

    const devices = (devRes.results || []).map((d) => ({
      id: d.id,
      device_id: d.device_id,
      device_label: d.device_model || d.device_label || "Dispozitiv",
      platform: normalizePlatformLabel(d.platform || d.client_type || "", d.device_id),
      app_version: d.app_version || "",
      current_stream: d.current_stream || "În meniu",
      last_ip: d.last_ip || "",
      last_seen_at: Number(d.telemetry_seen_at || d.last_seen_at || 0),
      created_at: Number(d.created_at || 0),
    }));

    let trialDeviceClaim = null;
    if (acc.device_fingerprint) {
      trialDeviceClaim = await env.DB
        .prepare("SELECT device_fingerprint, first_flo_id, first_ip, claimed_at FROM trial_devices WHERE device_fingerprint = ?")
        .bind(acc.device_fingerprint)
        .first();
    } else if (devRes.results && devRes.results.length > 0) {
      for (const dr of devRes.results) {
        if (dr.device_fingerprint) {
          trialDeviceClaim = await env.DB
            .prepare("SELECT device_fingerprint, first_flo_id, first_ip, claimed_at FROM trial_devices WHERE device_fingerprint = ?")
            .bind(dr.device_fingerprint)
            .first();
          if (trialDeviceClaim) break;
        }
      }
    }

    return jsonResponse({
      account: {
        ...enrichAccount(acc, now),
        trial_already_claimed: Boolean(Number(acc.trial_already_claimed || 0) || trialDeviceClaim),
        trial_device_claim: trialDeviceClaim || null,
      },
      devices,
      payments: payRes.results || [],
      server_time: now,
    });
  }

  if (action === "pending_payments") {
    const rawRes = await env.DB
      .prepare(
        `SELECT p.*, a.account_code, a.identifier, a.legacy_pairing_code
         FROM payments p
         LEFT JOIN accounts a ON a.id = COALESCE(p.account_id, p.license_id)
         WHERE p.status = 'pending' AND p.pending_verification = 1
         ORDER BY p.created_at DESC`
      )
      .all();
    const rawRows = rawRes.results || [];
    const grouped = groupPendingPayments(rawRows);
    return jsonResponse({
      pendingPayments: grouped,
      rawCount: rawRows.length,
      groupedCount: grouped.length,
      server_time: now,
    });
  }

  if (action === "history") {
    const [histPayRes, codesRes, repRes] = await Promise.all([
      env.DB
        .prepare(
          `SELECT p.*, a.account_code, a.identifier, a.legacy_pairing_code
           FROM payments p
           LEFT JOIN accounts a ON a.id = COALESCE(p.account_id, p.license_id)
           WHERE p.status != 'pending'
           ORDER BY p.created_at DESC
           LIMIT 120`
        )
        .all(),
      env.DB
        .prepare("SELECT * FROM activation_codes ORDER BY created_at DESC LIMIT 100")
        .all(),
      env.DB
        .prepare("SELECT * FROM stream_reports ORDER BY CASE WHEN status='open' THEN 0 ELSE 1 END, created_at DESC LIMIT 100")
        .all(),
    ]);

    return jsonResponse({
      payments: histPayRes.results || [],
      activation_codes: codesRes.results || [],
      stream_reports: repRes.results || [],
      server_time: now,
    });
  }

  // Paginated Users listing (replaces legacy LIMIT 200 cap)
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const limit = Math.min(100, Math.max(10, Number(url.searchParams.get("limit") || 50)));
  const offset = (page - 1) * limit;
  const filter = String(url.searchParams.get("filter") || "all").trim().toLowerCase();
  const rawSearch = String(url.searchParams.get("search") || "").trim().replace(/^#/, "").toLowerCase();

  const whereClauses = [];
  const binds = [];

  if (filter === "paid") {
    whereClauses.push("a.status = 'active' AND a.expires_at > ?");
    binds.push(now);
  } else if (filter === "trial") {
    whereClauses.push("((a.status = 'trial' AND a.expires_at > ?) OR a.status = 'trial_pending')");
    binds.push(now);
  } else if (filter === "expiring") {
    whereClauses.push("a.status IN ('active', 'trial') AND a.expires_at > ? AND a.expires_at <= ?");
    binds.push(now, now + 3 * DAY_MS);
  } else if (filter === "blocked") {
    whereClauses.push("a.status IN ('banned', 'suspended')");
  }

  if (rawSearch) {
    const pat = `%${rawSearch}%`;
    whereClauses.push(
      "(LOWER(COALESCE(a.account_code, '')) LIKE ? OR LOWER(COALESCE(a.identifier, '')) LIKE ? OR LOWER(COALESCE(a.legacy_pairing_code, '')) LIKE ? OR LOWER(COALESCE(a.id, '')) LIKE ?)"
    );
    binds.push(pat, pat, pat, pat);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
  const countRow = await env.DB
    .prepare(`SELECT COUNT(*) AS c FROM accounts a ${whereSql}`)
    .bind(...binds)
    .first();
  const totalCount = Number((countRow && countRow.c) || 0);
  const totalPages = Math.max(1, Math.ceil(totalCount / limit));

  const accountsRes = await env.DB
    .prepare(
      `SELECT a.*,
              (SELECT COUNT(*) FROM account_devices d WHERE d.account_id = a.id AND d.client_type != 'web' AND d.device_id NOT LIKE 'WEB-%') AS active_devices,
              (SELECT COUNT(*) FROM payments p WHERE p.account_id = a.id AND p.pending_verification = 1 AND p.status = 'pending') AS pending_payments
       FROM accounts a
       ${whereSql}
       ORDER BY a.last_seen_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...binds, limit, offset)
    .all();

  const users = (accountsRes.results || []).map((a) => enrichAccount(a, now));

  // If no explicit pagination param was passed (legacy direct call), also include auxiliary arrays cleanly
  const isUsersOnly = url.searchParams.has("page") || url.searchParams.has("filter") || url.searchParams.has("search");
  if (isUsersOnly) {
    return jsonResponse({
      totalCount,
      page,
      limit,
      totalPages,
      users,
      accounts: users,
      server_time: now,
    });
  }

  const [paymentsRes, codesRes, reportsRes] = await Promise.all([
    env.DB
      .prepare(
        `SELECT p.*, a.account_code, a.identifier, a.legacy_pairing_code
         FROM payments p LEFT JOIN accounts a ON a.id = COALESCE(p.account_id, p.license_id)
         ORDER BY p.pending_verification DESC, p.created_at DESC LIMIT 120`
      )
      .all(),
    env.DB.prepare("SELECT * FROM activation_codes ORDER BY created_at DESC LIMIT 100").all(),
    env.DB.prepare("SELECT * FROM stream_reports ORDER BY CASE WHEN status='open' THEN 0 ELSE 1 END, created_at DESC LIMIT 100").all(),
  ]);

  return jsonResponse({
    totalCount,
    page,
    limit,
    totalPages,
    users,
    accounts: users,
    licenses: users,
    payments: paymentsRes.results || [],
    activation_codes: codesRes.results || [],
    stream_reports: reportsRes.results || [],
    server_time: now,
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!isAdminAuthorized(request, env)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    await ensureAuthAndTrialSchema(env.DB);
    const body = await request.json();
    const action = body.action;
    const now = Date.now();

    if (action === "extend") {
      const accountId = String(body.account_id || body.license_id || "");
      const planKey = String(body.plan || "family");
      const days = Number(body.days !== undefined ? body.days : PLAN_DAYS);
      if (!Number.isFinite(days) || days === 0) {
        return jsonResponse({ error: "Număr de zile invalid" }, 400);
      }

      if (days < 0) {
        const acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(accountId).first();
        if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);
        const pricing = resolvePlanPricing(planKey, body.promo_code || "");
        const base = Number(acc.expires_at || now);
        const newExpires = Math.max(now - 1000, base + days * DAY_MS);
        const newStatus = newExpires > now ? "active" : acc.status;
        await env.DB
          .prepare("UPDATE accounts SET plan = ?, max_devices = ?, status = ?, expires_at = ?, updated_at = ? WHERE id = ?")
          .bind(pricing.key, pricing.maxDevices, newStatus, newExpires, now, accountId)
          .run();
        const payId = randomId("adj");
        await env.DB
          .prepare(
            "INSERT INTO payments (id, account_id, license_id, provider, external_tx_id, plan, promo_code, amount_ron, currency, amount_charged, status, pending_verification, note, created_at) VALUES (?, ?, ?, 'admin', ?, ?, NULL, 0, 'RON', ?, 'completed', 0, ?, ?)"
          )
          .bind(
            payId,
            accountId,
            accountId,
            `ADJ:${accountId}:${now}`,
            pricing.key,
            `${pricing.name} ${days}z (Ajustare Admin)`,
            String(body.note || `Ajustare manuală ${pricing.name} ${days} zile`),
            now
          )
          .run();
        const updated = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(accountId).first();
        return jsonResponse({ ok: true, account: enrichAccount(updated, now) });
      }

      const pricing = resolvePlanPricing(planKey, body.promo_code || "");
      const res = await creditAccountFromPayment(env.DB, {
        accountId,
        provider: "admin",
        externalTxId: `ADM:${accountId}:${now}`,
        planKey: pricing.key,
        amountRon: pricing.priceRon,
        currency: "RON",
        amountCharged: `${pricing.name} +${days}z (Admin)`,
        days,
        note: String(body.note || `Activare manuală ${pricing.name} +${days} zile`),
      });
      return jsonResponse({ ok: true, account: enrichAccount(res.account, now) });
    }

    if (action === "extend_trial_24h" || action === "grant_trial_48h") {
      const accountId = String(body.account_id || body.license_id || "");
      const acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(accountId).first();
      if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);
      const addHours = action === "grant_trial_48h" ? TRIAL_HOURS : 24;
      const base = acc.expires_at ? Math.max(now, Number(acc.expires_at)) : now;
      const newExpires = base + addHours * 3600 * 1000;
      await env.DB
        .prepare("UPDATE accounts SET plan = 'trial', status = 'trial', trial_started_at = COALESCE(trial_started_at, ?), trial_already_claimed = 0, expires_at = ?, updated_at = ? WHERE id = ?")
        .bind(now, newExpires, now, accountId)
        .run();
      const updated = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(accountId).first();
      return jsonResponse({ ok: true, hours_added: addHours, expires_at: newExpires, account: enrichAccount(updated, now) });
    }

    if (action === "cleanup_ghost_trials_execute") {
      const olderThan7d = now - 7 * DAY_MS;
      const inactive48h = now - 48 * 3600 * 1000;
      const reqIds = Array.isArray(body.account_ids) ? body.account_ids.map((x) => String(x || "")).filter(Boolean) : [];
      const rowsRes = await env.DB
        .prepare(
          `SELECT a.id, a.account_code, COALESCE(cs.vod_progress_json, '[]') AS vod_progress_json
           FROM accounts a
           LEFT JOIN cloud_sync cs ON cs.account_id = a.id
           WHERE a.plan = 'trial'
             AND a.trial_started_at IS NULL
             AND a.status IN ('trial', 'trial_pending')
             AND a.created_at < ?
             AND COALESCE(a.last_seen_at, a.created_at) < ?
             AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.account_id = a.id OR p.license_id = a.id)
             AND NOT EXISTS (SELECT 1 FROM activation_codes ac WHERE ac.used_by_account_id = a.id OR ac.used_by_license_id = a.id)
           ORDER BY a.created_at ASC
           LIMIT 500`
        )
        .bind(olderThan7d, inactive48h)
        .all();

      const reqSet = reqIds.length > 0 ? new Set(reqIds) : null;
      const safeIds = (rowsRes.results || [])
        .filter((r) => {
          const vp = String(r.vod_progress_json || "[]").trim();
          const noVod = vp === "" || vp === "[]" || vp === "null";
          return noVod && (!reqSet || reqSet.has(r.id));
        })
        .map((r) => r.id);

      let deletedCount = 0;
      for (const accId of safeIds) {
        await env.DB.prepare("DELETE FROM account_devices WHERE account_id = ?").bind(accId).run();
        await env.DB.prepare("DELETE FROM cloud_sync WHERE account_id = ?").bind(accId).run();
        await env.DB.prepare("DELETE FROM device_hardware_locks WHERE account_id = ?").bind(accId).run();
        try {
          await env.DB.prepare("DELETE FROM device_telemetry WHERE account_id = ?").bind(accId).run();
        } catch {}
        const delRes = await env.DB
          .prepare("DELETE FROM accounts WHERE id = ? AND plan = 'trial' AND trial_started_at IS NULL")
          .bind(accId)
          .run();
        if (delRes.meta && delRes.meta.changes > 0) deletedCount++;
      }

      return jsonResponse({ ok: true, deleted_count: deletedCount });
    }

    if (action === "approve_payment") {
      const payId = String(body.payment_id || "");
      const pay = await env.DB.prepare("SELECT * FROM payments WHERE id = ?").bind(payId).first();
      if (!pay) return jsonResponse({ error: "Plată negăsită" }, 404);
      if (pay.status === "completed") {
        return jsonResponse({ ok: true, already_completed: true });
      }
      const targetAccId = pay.account_id || pay.license_id;
      const planKey = String(body.plan || pay.plan || "family");
      const noteDaysMatch = String(pay.note || "").match(/(\d+)\s+zile/i);
      const inferredDays = noteDaysMatch ? Number(noteDaysMatch[1]) : PLAN_DAYS;
      const days = Number(body.days || inferredDays || PLAN_DAYS);

      await env.DB
        .prepare("UPDATE payments SET status = 'completed', pending_verification = 0, plan = ? WHERE id = ? AND status = 'pending'")
        .bind(planKey, payId)
        .run();

      // Clear any duplicate pending requests grouped in the same batch / 10-minute window for this account
      const siblingIds = Array.isArray(body.payment_ids)
        ? body.payment_ids.map((x) => String(x || "")).filter((x) => x && x !== payId)
        : [];
      for (const sid of siblingIds) {
        await env.DB.prepare("DELETE FROM payments WHERE id = ? AND status = 'pending'").bind(sid).run();
      }
      if (targetAccId) {
        await env.DB
          .prepare("DELETE FROM payments WHERE account_id = ? AND id != ? AND status = 'pending' AND ABS(created_at - ?) <= 600000")
          .bind(targetAccId, payId, Number(pay.created_at || now))
          .run();
      }

      const updated = await extendAccountPlan(env.DB, targetAccId, {
        planKey,
        days,
        promoCode: pay.promo_code || "",
        now,
      });
      return jsonResponse({ ok: true, account: enrichAccount(updated, now) });
    }

    if (action === "reject_payment") {
      const ids = Array.isArray(body.payment_ids) && body.payment_ids.length > 0
        ? body.payment_ids.map((x) => String(x || "")).filter(Boolean)
        : [String(body.payment_id || "")].filter(Boolean);
      if (ids.length === 0) return jsonResponse({ error: "payment_id lipsă" }, 400);
      for (const id of ids) {
        await env.DB.prepare("DELETE FROM payments WHERE id = ? AND status = 'pending'").bind(id).run();
      }
      return jsonResponse({ ok: true, deleted: ids });
    }

    if (action === "remove_device") {
      const accountId = String(body.account_id || "");
      const deviceId = String(body.device_id || "");
      if (!accountId || !deviceId) return jsonResponse({ error: "account_id sau device_id lipsă" }, 400);
      await env.DB.prepare("DELETE FROM account_devices WHERE account_id = ? AND device_id = ?").bind(accountId, deviceId).run();
      await env.DB.prepare("DELETE FROM device_telemetry WHERE account_id = ? AND device_id = ?").bind(accountId, deviceId).run();
      return jsonResponse({ ok: true, removed_device_id: deviceId });
    }

    if (action === "set_status") {
      const accountId = String(body.account_id || body.license_id || "");
      let newStatus = body.status === "banned" ? "banned" : "active";
      if (newStatus === "active") {
        const acc = await env.DB.prepare("SELECT plan, trial_started_at FROM accounts WHERE id = ?").bind(accountId).first();
        if (acc && acc.plan === "trial") {
          newStatus = acc.trial_started_at ? "trial" : "trial_pending";
        }
      }
      await env.DB.prepare("UPDATE accounts SET status = ?, updated_at = ? WHERE id = ?").bind(newStatus, now, accountId).run();
      return jsonResponse({ ok: true, status: newStatus });
    }

    if (action === "resolve_report") {
      const repId = String(body.report_id || "");
      if (body.mode === "delete") {
        await env.DB.prepare("DELETE FROM stream_reports WHERE id = ?").bind(repId).run();
      } else {
        await env.DB.prepare("UPDATE stream_reports SET status = 'resolved' WHERE id = ?").bind(repId).run();
      }
      return jsonResponse({ ok: true });
    }

    if (action === "generate_codes") {
      const count = Math.min(50, Math.max(1, Number(body.count || 5)));
      const days = Number(body.days || PLAN_DAYS);
      const plan = body.plan === "solo" ? "solo" : "family";
      const created = [];
      for (let i = 0; i < count; i++) {
        const code = generateVoucherCode();
        await env.DB
          .prepare("INSERT OR IGNORE INTO activation_codes (code, days, plan, status, created_at) VALUES (?, ?, ?, 'unused', ?)")
          .bind(code, days, plan, now)
          .run();
        created.push(code);
      }
      return jsonResponse({ ok: true, codes: created });
    }

    return jsonResponse({ error: "Acțiune necunoscută" }, 400);
  } catch (err) {
    return jsonResponse({ error: err.message || "Admin action error" }, 400);
  }
}
