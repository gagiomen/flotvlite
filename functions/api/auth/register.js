import {
  DAY_MS,
  PLAN_DAYS,
  TRIAL_HOURS,
  TRIAL_MS,
  computeAccountStatus,
  enforceRateLimit,
  ensureAuthAndTrialSchema,
  ensureDeviceSlotForAccount,
  extractDeviceFingerprint,
  extractHardwareInfo,
  findLockedAccountForHardware,
  getClientIp,
  handleOptions,
  hashPassword,
  hashPin,
  isAndroidClientRequest,
  isValidEmail,
  isValidIdentifier,
  isValidPassword,
  isValidPin,
  isWebBrowserDevice,
  jsonResponse,
  nextAccountCode,
  normalizeIdentifier,
  randomId,
  rateLimitResponse,
  resolveEffectiveMaxDevices,
  signAccountSessionToken,
  upsertHardwareLock,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export function buildPublicAccountObj(acc, origin, now = Date.now()) {
  const st = computeAccountStatus(acc, now);
  return {
    id: acc.id,
    account_code: acc.account_code,
    flo_id: acc.account_code,
    legacy_pairing_code: acc.legacy_pairing_code || "",
    identifier: acc.identifier || acc.email || "",
    email: acc.email || (isValidEmail(acc.identifier) ? acc.identifier : ""),
    needs_credentials: !(acc.identifier || acc.email) || !(acc.password_hash || acc.pin_hash),
    plan: acc.plan || "trial",
    max_devices: resolveEffectiveMaxDevices(acc),
    status: st.effectiveStatus,
    licensed: st.playable,
    locked: !st.playable,
    trial_started: st.trialStarted,
    trialPending: st.trialPending,
    trial_pending: st.trialPending,
    trialAlreadyClaimed: st.trialAlreadyClaimed,
    trial_already_claimed: st.trialAlreadyClaimed,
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
    await ensureAuthAndTrialSchema(env.DB);
    const body = await request.json();
    const rawIdent = body.email !== undefined && String(body.email || "").trim() ? body.email : body.identifier;
    const identifier = normalizeIdentifier(rawIdent);
    const email = isValidEmail(identifier) ? identifier : null;
    const rawPassword = body.password !== undefined ? String(body.password) : "";
    const rawPin = body.pin !== undefined ? String(body.pin).trim() : "";
    const usingPassword = body.password !== undefined || (rawPin && !isValidPin(rawPin));
    const secretValue = body.password !== undefined ? rawPassword : rawPin;

    const deviceId = String(body.device_id || "").trim().slice(0, 128);
    const deviceLabel = String(body.device_label || "Dispozitiv").trim().slice(0, 80);
    const clientType = String(body.client_type || "").trim().toLowerCase();
    const migrateCurrent = Boolean(body.migrate_current);

    if (!isValidIdentifier(identifier)) {
      return jsonResponse({ error: "Introdu un email sau username valid (min. 3 caractere, fără spații)." }, 400);
    }
    if (usingPassword) {
      if (!isValidPassword(secretValue)) {
        return jsonResponse({ error: "Parola trebuie să conțină minim 6 caractere." }, 400);
      }
    } else if (!isValidPin(secretValue)) {
      return jsonResponse({ error: "Parola trebuie să aibă minim 6 caractere (sau PIN din 4–6 cifre)." }, 400);
    }
    if (deviceId.length < 8) {
      return jsonResponse({ error: "device_id invalid" }, 400);
    }

    const ip = getClientIp(request);
    const rl = await enforceRateLimit(env.DB, `reg:${ip}`, 8, 15 * 60 * 1000, true);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

    const exists = await env.DB
      .prepare("SELECT id FROM accounts WHERE identifier = ? OR (email IS NOT NULL AND email = ?)")
      .bind(identifier, email || identifier)
      .first();
    if (exists) {
      return jsonResponse({ error: "Acest email/utilizator există deja. Folosește Autentificare." }, 409);
    }

    const now = Date.now();
    const passwordHash = usingPassword ? await hashPassword(secretValue) : null;
    const pinHash = !usingPassword ? await hashPin(secretValue) : null;
    const origin = new URL(request.url).origin;
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
    const hwInfo = await extractHardwareInfo(request, body);
    const fp = extractDeviceFingerprint(request, body);
    const isAndroid = isAndroidClientRequest(request, body);
    const ctype = ["web", "tv", "mobile"].includes(clientType)
      ? clientType
      : deviceId.startsWith("WEB-")
      ? "web"
      : deviceId.startsWith("MOB-")
      ? "mobile"
      : "tv";

    if (migrateCurrent) {
      const existingDev = await env.DB.prepare("SELECT * FROM account_devices WHERE device_id = ?").bind(deviceId).first();
      let guestAcc = existingDev
        ? await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(existingDev.account_id).first()
        : null;
      if (!guestAcc && hwInfo.hardwareFp) {
        const locked = await findLockedAccountForHardware(env.DB, hwInfo);
        if (locked && locked.account) {
          guestAcc = locked.account;
        }
      }
      if (guestAcc && !guestAcc.identifier && !guestAcc.password_hash && !guestAcc.pin_hash) {
        await env.DB
          .prepare("UPDATE accounts SET identifier = ?, email = ?, password_hash = ?, pin_hash = ?, updated_at = ? WHERE id = ?")
          .bind(identifier, email, passwordHash, pinHash, now, guestAcc.id)
          .run();
        await upsertHardwareLock(env.DB, guestAcc.id, deviceId, ctype, hwInfo);
        const updatedAcc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(guestAcc.id).first();
        const isWeb = isWebBrowserDevice(ctype, deviceId);
        const slot = await ensureDeviceSlotForAccount(env.DB, updatedAcc, deviceId, deviceLabel, ctype, fp);
        const devJti = isWeb ? "web" : (slot.ok ? slot.device.session_jti : (existingDev ? existingDev.session_jti : randomId("jti")));
        const devIdForToken = isWeb ? "" : (slot.ok ? slot.device.device_id : deviceId);
        const token = await signAccountSessionToken(secret, {
          accountId: updatedAcc.id,
          deviceId: devIdForToken,
          sessionJti: devJti,
          expiresAt: now + 30 * DAY_MS,
        });
        const accPub = buildPublicAccountObj(updatedAcc, origin, now);
        return jsonResponse({
          ok: true,
          authenticated: true,
          requireAuth: false,
          flo_id: updatedAcc.account_code,
          trialPending: accPub.trialPending,
          trialAlreadyClaimed: accPub.trialAlreadyClaimed,
          message: `Cont creat cu succes! ID-ul tău unic de suport și plată este #${updatedAcc.account_code}`,
          session_token: token,
          account: accPub,
        });
      }
    }

    let initPlan = "trial";
    let initStatus = "trial_pending";
    let initTrialStarted = null;
    let initExpires = null;
    let initTrialClaimedFlag = 0;
    let trialAlreadyClaimed = false;
    let trialGrantedNow = false;

    if (isAndroid && fp.length >= 10) {
      const existingFp = await env.DB
        .prepare("SELECT first_flo_id FROM trial_devices WHERE device_fingerprint = ?")
        .bind(fp)
        .first();
      let ipTrialsCount = 0;
      if (!existingFp && ip) {
        const ipRow = await env.DB
          .prepare("SELECT COUNT(*) as c FROM trial_devices WHERE first_ip = ? AND claimed_at >= ?")
          .bind(ip, now - DAY_MS)
          .first();
        ipTrialsCount = Number((ipRow && ipRow.c) || 0);
      }
      if (existingFp || ipTrialsCount >= 2) {
        initPlan = "expired";
        initStatus = "expired";
        initExpires = now;
        initTrialClaimedFlag = 1;
        trialAlreadyClaimed = true;
      } else {
        initPlan = "trial";
        initStatus = "trial";
        initTrialStarted = now;
        initExpires = now + TRIAL_MS;
        trialGrantedNow = true;
      }
    }

    const accId = randomId("acc");
    const devRowId = randomId("dev");
    const accCode = await nextAccountCode(env.DB);
    const jti = randomId("jti");

    await env.DB
      .prepare(
        "INSERT INTO accounts (id, account_code, identifier, email, pin_hash, password_hash, plan, max_devices, status, trial_started_at, trial_already_claimed, device_fingerprint, expires_at, last_seen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 5, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
      .bind(
        accId,
        accCode,
        identifier,
        email,
        pinHash,
        passwordHash,
        initPlan,
        initStatus,
        initTrialStarted,
        initTrialClaimedFlag,
        fp || null,
        initExpires,
        now,
        now,
        now
      )
      .run();

    if (trialGrantedNow && fp.length >= 10) {
      await env.DB
        .prepare("INSERT OR IGNORE INTO trial_devices (device_fingerprint, first_flo_id, first_ip, claimed_at) VALUES (?, ?, ?, ?)")
        .bind(fp, accCode, ip || "", now)
        .run();
    }

    const isWeb = isWebBrowserDevice(ctype, deviceId);
    await env.DB.prepare("DELETE FROM account_devices WHERE device_id = ?").bind(deviceId).run();
    if (!isWeb) {
      await env.DB
        .prepare(
          "INSERT INTO account_devices (id, account_id, device_id, device_label, client_type, device_fingerprint, session_jti, last_seen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )
        .bind(devRowId, accId, deviceId, deviceLabel, ctype, fp || null, jti, now, now)
        .run();
    }

    await env.DB
      .prepare("INSERT OR IGNORE INTO cloud_sync (account_id, favorites_json, vod_progress_json, updated_at) VALUES (?, '[]', '[]', ?)")
      .bind(accId, now)
      .run();

    await upsertHardwareLock(env.DB, accId, deviceId, ctype, hwInfo);

    const acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(accId).first();
    const token = await signAccountSessionToken(secret, {
      accountId: acc.id,
      deviceId: isWeb ? "" : deviceId,
      sessionJti: isWeb ? "web" : jti,
      expiresAt: now + 30 * DAY_MS,
    });
    const accPub = buildPublicAccountObj(acc, origin, now);
    const trialPending = accPub.trialPending;

    const msg = trialAlreadyClaimed
      ? `Cont creat (#${accCode}), dar acest dispozitiv a beneficiat deja de perioada de testare gratuită. Alege Solo sau Family pentru activare.`
      : trialPending
      ? `Cont creat cu succes! ID-ul tău unic de suport și plată este #${accCode}. Trial-ul de 48h se activează automat la prima conectare din aplicația Android TV / Mobile.`
      : `Cont creat cu succes! ID-ul tău unic de suport și plată este #${accCode}`;

    return jsonResponse({
      ok: true,
      authenticated: true,
      requireAuth: false,
      flo_id: acc.account_code,
      trialAlreadyClaimed,
      trialPending,
      message: msg,
      session_token: token,
      account: accPub,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare la înregistrare" }, 400);
  }
}
