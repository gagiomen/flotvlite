import {
  DAY_MS,
  PLAN_DAYS,
  computeAccountStatus,
  creditAccountFromPayment,
  extendAccountPlan,
  generateVoucherCode,
  handleOptions,
  isAdminAuthorized,
  jsonResponse,
  resolveEffectiveMaxDevices,
  resolvePlanPricing,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!isAdminAuthorized(request, env)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  const now = Date.now();
  const accountsRes = await env.DB
    .prepare(
      `SELECT a.*, (SELECT COUNT(*) FROM account_devices d WHERE d.account_id = a.id) as active_devices,
       (SELECT COUNT(*) FROM payments p WHERE p.account_id = a.id AND p.pending_verification = 1 AND p.status = 'pending') as pending_payments
       FROM accounts a ORDER BY a.last_seen_at DESC LIMIT 200`
    )
    .all();

  const accounts = (accountsRes.results || []).map((a) => {
    const st = computeAccountStatus(a, now);
    return {
      ...a,
      max_devices: resolveEffectiveMaxDevices(a),
      effective_status: st.effectiveStatus,
      playable: st.playable,
      hours_left: st.hoursLeft,
      mins_left: st.minsLeft,
      days_left: st.daysLeft,
    };
  });

  const payments = await env.DB
    .prepare(
      `SELECT p.*, a.account_code, a.identifier, a.legacy_pairing_code
       FROM payments p LEFT JOIN accounts a ON a.id = COALESCE(p.account_id, p.license_id)
       ORDER BY p.pending_verification DESC, p.created_at DESC LIMIT 120`
    )
    .all();

  const codes = await env.DB
    .prepare("SELECT * FROM activation_codes ORDER BY created_at DESC LIMIT 100")
    .all();

  const reports = await env.DB
    .prepare("SELECT * FROM stream_reports ORDER BY CASE WHEN status='open' THEN 0 ELSE 1 END, created_at DESC LIMIT 100")
    .all();

  return jsonResponse({
    accounts,
    licenses: accounts, // backward compatibility key
    payments: payments.results || [],
    activation_codes: codes.results || [],
    stream_reports: reports.results || [],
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
    const body = await request.json();
    const action = body.action;
    const now = Date.now();

    if (action === "extend") {
      const accountId = String(body.account_id || body.license_id || "");
      const planKey = String(body.plan || "family");
      const days = Number(body.days || PLAN_DAYS);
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
      return jsonResponse({ ok: true, account: res.account });
    }

    if (action === "extend_trial_24h") {
      const accountId = String(body.account_id || body.license_id || "");
      const acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(accountId).first();
      if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);
      const base = acc.expires_at ? Math.max(now, Number(acc.expires_at)) : now;
      const newExpires = base + 24 * 3600 * 1000;
      await env.DB
        .prepare("UPDATE accounts SET status = 'trial', trial_started_at = COALESCE(trial_started_at, ?), expires_at = ?, updated_at = ? WHERE id = ?")
        .bind(now, newExpires, now, accountId)
        .run();
      return jsonResponse({ ok: true, expires_at: newExpires });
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
      const updated = await extendAccountPlan(env.DB, targetAccId, {
        planKey,
        days,
        promoCode: pay.promo_code || "",
        now,
      });
      return jsonResponse({ ok: true, account: updated });
    }

    if (action === "reject_payment") {
      const payId = String(body.payment_id || "");
      if (!payId) return jsonResponse({ error: "payment_id lipsă" }, 400);
      await env.DB.prepare("DELETE FROM payments WHERE id = ? AND status = 'pending'").bind(payId).run();
      return jsonResponse({ ok: true, deleted: payId });
    }

    if (action === "set_status") {
      const accountId = String(body.account_id || body.license_id || "");
      const newStatus = body.status === "banned" ? "banned" : "active";
      await env.DB.prepare("UPDATE accounts SET status = ?, updated_at = ? WHERE id = ?").bind(newStatus, now, accountId).run();
      return jsonResponse({ ok: true });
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
