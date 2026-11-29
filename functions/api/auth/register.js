import {
  PLAN_DAYS,
  TRIAL_HOURS,
  computeAccountStatus,
  createOrGetDeviceAccount,
  handleOptions,
  hashPin,
  isValidIdentifier,
  isValidPin,
  jsonResponse,
  nextAccountCode,
  normalizeIdentifier,
  randomId,
  signAccountSessionToken,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export function buildPublicAccountObj(acc, origin, now = Date.now()) {
  const st = computeAccountStatus(acc, now);
  return {
    id: acc.id,
    account_code: acc.account_code,
    legacy_pairing_code: acc.legacy_pairing_code || "",
    identifier: acc.identifier || "",
    needs_credentials: !acc.identifier,
    plan: acc.plan || "trial",
    max_devices: Number(acc.max_devices || 3),
    status: st.effectiveStatus,
    licensed: st.playable,
    locked: !st.playable,
    trial_started: st.trialStarted,
    trial_started_at: acc.trial_started_at ? Number(acc.trial_started_at) : null,
    expires_at: acc.expires_at ? Number(acc.expires_at) : null,
    ms_left: st.msLeft,
    hours_left: st.hoursLeft,
    mins_left: st.minsLeft,
    days_left: st.daysLeft,
    promo_code: acc.promo_code || "",
    pay_url: `${origin}/pay?code=${encodeURIComponent(acc.account_code)}`,
    plan_days: PLAN_DAYS,
    trial_hours: TRIAL_HOURS,
  };
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    const body = await request.json();
    const identifier = normalizeIdentifier(body.identifier);
    const pin = String(body.pin || "").trim();
    const deviceId = String(body.device_id || "").trim().slice(0, 128);
    const deviceLabel = String(body.device_label || "Dispozitiv").trim().slice(0, 80);
    const clientType = String(body.client_type || "").trim().toLowerCase();
    const migrateCurrent = Boolean(body.migrate_current);

    if (!isValidIdentifier(identifier)) {
      return jsonResponse({ error: "Introdu un email sau username valid (min. 3 caractere, fără spații)." }, 400);
    }
    if (!isValidPin(pin)) {
      return jsonResponse({ error: "PIN-ul trebuie să conțină exact 4–6 cifre." }, 400);
    }
    if (deviceId.length < 8) {
      return jsonResponse({ error: "device_id invalid" }, 400);
    }

    const exists = await env.DB.prepare("SELECT id FROM accounts WHERE identifier = ?").bind(identifier).first();
    if (exists) {
      return jsonResponse({ error: "Acest email/utilizator există deja. Folosește Autentificare." }, 409);
    }

    const now = Date.now();
    const pinHash = await hashPin(pin);
    const origin = new URL(request.url).origin;
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";

    // Optionally claim the current guest device account if it has no email/PIN yet
    if (migrateCurrent) {
      const existingDev = await env.DB.prepare("SELECT * FROM account_devices WHERE device_id = ?").bind(deviceId).first();
      if (existingDev) {
        const guestAcc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(existingDev.account_id).first();
        if (guestAcc && !guestAcc.identifier) {
          await env.DB
            .prepare("UPDATE accounts SET identifier = ?, pin_hash = ?, updated_at = ? WHERE id = ?")
            .bind(identifier, pinHash, now, guestAcc.id)
            .run();
          const updatedAcc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(guestAcc.id).first();
          const token = await signAccountSessionToken(secret, {
            accountId: updatedAcc.id,
            deviceId: existingDev.device_id,
            sessionJti: existingDev.session_jti,
            expiresAt: now + 30 * 86400000,
          });
          return jsonResponse({
            ok: true,
            session_token: token,
            account: buildPublicAccountObj(updatedAcc, origin, now),
          });
        }
      }
    }

    const accId = randomId("acc");
    const devRowId = randomId("dev");
    const accCode = await nextAccountCode(env.DB);
    const jti = randomId("jti");
    const ctype = ["web", "tv", "mobile"].includes(clientType)
      ? clientType
      : deviceId.startsWith("WEB-")
      ? "web"
      : deviceId.startsWith("MOB-")
      ? "mobile"
      : "tv";

    await env.DB
      .prepare(
        "INSERT INTO accounts (id, account_code, identifier, pin_hash, plan, max_devices, status, trial_started_at, expires_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'trial', 3, 'trial_pending', NULL, NULL, ?, ?, ?)"
      )
      .bind(accId, accCode, identifier, pinHash, now, now, now)
      .run();

    // Move device_id onto the new account
    await env.DB.prepare("DELETE FROM account_devices WHERE device_id = ?").bind(deviceId).run();
    await env.DB
      .prepare(
        "INSERT INTO account_devices (id, account_id, device_id, device_label, client_type, session_jti, last_seen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      )
      .bind(devRowId, accId, deviceId, deviceLabel, ctype, jti, now, now)
      .run();

    await env.DB
      .prepare("INSERT OR IGNORE INTO cloud_sync (account_id, favorites_json, vod_progress_json, updated_at) VALUES (?, '[]', '[]', ?)")
      .bind(accId, now)
      .run();

    const acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(accId).first();
    const token = await signAccountSessionToken(secret, {
      accountId: acc.id,
      deviceId,
      sessionJti: jti,
      expiresAt: now + 30 * 86400000,
    });

    return jsonResponse({
      ok: true,
      session_token: token,
      account: buildPublicAccountObj(acc, origin, now),
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare la înregistrare" }, 400);
  }
}
