import {
  DAY_MS,
  claimAndroidTrialIfEligible,
  enforceRateLimit,
  ensureAuthAndTrialSchema,
  ensureDeviceSlotForAccount,
  extractDeviceFingerprint,
  extractHardwareInfo,
  findAccountByAnyCode,
  getClientIp,
  handleOptions,
  isAndroidClientRequest,
  jsonResponse,
  normalizeIdentifier,
  rateLimitResponse,
  signAccountSessionToken,
  upsertHardwareLock,
  verifyAccountSecret,
} from "../_shared.js";
import { buildPublicAccountObj } from "./register.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    await ensureAuthAndTrialSchema(env.DB);
    const body = await request.json();
    const rawIdent = String(body.identifier || body.email || body.flo_id || body.account_code || "").trim();
    const identifier = normalizeIdentifier(rawIdent);
    const secretInput = String(body.password !== undefined ? body.password : (body.pin || "")).trim();
    const deviceId = String(body.device_id || "").trim().slice(0, 128);
    const deviceLabel = String(body.device_label || "Dispozitiv").trim().slice(0, 80);
    const clientType = String(body.client_type || "").trim().toLowerCase();

    if (!identifier) {
      return jsonResponse({ error: "Introdu emailul/utilizatorul sau ID-ul #FLOxxxx." }, 400);
    }
    if (deviceId.length < 8) {
      return jsonResponse({ error: "device_id invalid" }, 400);
    }

    const ip = getClientIp(request);
    const rlIdent = await enforceRateLimit(env.DB, `login:${ip}:${identifier}`, 10, 5 * 60 * 1000, true);
    if (!rlIdent.allowed) return rateLimitResponse(rlIdent.retryAfterSec, "Prea multe încercări de autentificare. Așteaptă 5 minute.");
    const rlIp = await enforceRateLimit(env.DB, `login_ip:${ip}`, 25, 5 * 60 * 1000, true);
    if (!rlIp.allowed) return rateLimitResponse(rlIp.retryAfterSec);

    let acc = await env.DB
      .prepare("SELECT * FROM accounts WHERE identifier = ? OR (email IS NOT NULL AND email = ?)")
      .bind(identifier, identifier)
      .first();
    let matchedByFloCode = false;
    if (!acc) {
      acc = await findAccountByAnyCode(env.DB, rawIdent);
      matchedByFloCode = Boolean(acc);
    }
    if (!acc) {
      return jsonResponse({ error: "Cont inexistent. Verifică emailul sau ID-ul #FLO." }, 401);
    }

    const hasCredentials = Boolean(acc.password_hash || acc.pin_hash);
    if (hasCredentials) {
      if (!secretInput) {
        return jsonResponse({ error: "Introdu parola (sau PIN-ul) contului." }, 401);
      }
      const okSecret = await verifyAccountSecret(secretInput, acc);
      if (!okSecret) {
        return jsonResponse({ error: "Parolă sau PIN incorect." }, 401);
      }
    } else if (!matchedByFloCode) {
      return jsonResponse({ error: "Cont inexistent sau fără parolă configurată." }, 401);
    }

    if (acc.status === "banned" || acc.status === "suspended") {
      return jsonResponse({ error: "Acest cont a fost blocat de administrator." }, 403);
    }

    const now = Date.now();
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
    const origin = new URL(request.url).origin;
    const hwInfo = await extractHardwareInfo(request, body);
    const fp = extractDeviceFingerprint(request, body);
    const isAndroid = isAndroidClientRequest(request, body);

    const slot = await ensureDeviceSlotForAccount(env.DB, acc, deviceId, deviceLabel, clientType, fp);

    if (!slot.ok) {
      const manageToken = await signAccountSessionToken(secret, {
        accountId: acc.id,
        deviceId: "MANAGE",
        sessionJti: "manage",
        expiresAt: now + 3600000,
      });
      return jsonResponse(
        {
          error: "DEVICE_LIMIT_REACHED",
          message: `Limita de ${slot.maxDevices} dispozitiv(e) active simultan pentru pachetul tău a fost atinsă. Deconectează unul mai jos pentru a continua.`,
          account_code: acc.account_code,
          plan: acc.plan,
          max_devices: slot.maxDevices,
          devices: slot.devices,
          manage_token: manageToken,
        },
        409
      );
    }

    let trialAlreadyClaimed = Boolean(Number(acc.trial_already_claimed || 0));
    if (isAndroid && acc.status === "trial_pending") {
      const claimRes = await claimAndroidTrialIfEligible(env.DB, acc, {
        deviceFingerprint: fp,
        rawIp: ip,
        ipHash: hwInfo.ipHash,
        now,
      });
      acc = claimRes.account;
      if (claimRes.trialAlreadyClaimed) trialAlreadyClaimed = true;
    }

    await upsertHardwareLock(env.DB, acc.id, slot.device.device_id || deviceId, clientType || slot.device.client_type || "web", hwInfo);

    const token = await signAccountSessionToken(secret, {
      accountId: acc.id,
      deviceId: slot.device.device_id,
      sessionJti: slot.device.session_jti,
      expiresAt: now + 30 * DAY_MS,
    });

    const accPub = buildPublicAccountObj(acc, origin, now);
    const msg = trialAlreadyClaimed && !accPub.licensed
      ? "Acest dispozitiv a beneficiat deja de perioada de testare gratuită. Alege Solo sau Family pentru activare."
      : accPub.trialPending
      ? "Autentificat! Trial-ul se va activa automat la prima conectare pe Android TV / Mobile."
      : "Autentificare reușită!";

    return jsonResponse({
      ok: true,
      authenticated: true,
      requireAuth: false,
      flo_id: acc.account_code,
      trialPending: accPub.trialPending,
      trialAlreadyClaimed: accPub.trialAlreadyClaimed,
      message: msg,
      session_token: token,
      account: accPub,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare la autentificare" }, 400);
  }
}
