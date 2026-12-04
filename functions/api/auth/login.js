import {
  DAY_MS,
  enforceRateLimit,
  ensureDeviceSlotForAccount,
  extractHardwareInfo,
  getClientIp,
  handleOptions,
  isValidPin,
  jsonResponse,
  normalizeIdentifier,
  normalizeLookupCode,
  rateLimitResponse,
  signAccountSessionToken,
  upsertHardwareLock,
  verifyPin,
} from "../_shared.js";
import { buildPublicAccountObj } from "./register.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    const body = await request.json();
    const rawIdent = String(body.identifier || "").trim();
    const identifier = normalizeIdentifier(rawIdent);
    const pin = String(body.pin || "").trim();
    const deviceId = String(body.device_id || "").trim().slice(0, 128);
    const deviceLabel = String(body.device_label || "Dispozitiv").trim().slice(0, 80);
    const clientType = String(body.client_type || "").trim().toLowerCase();

    if (!identifier || !isValidPin(pin)) {
      return jsonResponse({ error: "Introdu email/utilizator și PIN-ul din 4–6 cifre." }, 400);
    }
    if (deviceId.length < 8) {
      return jsonResponse({ error: "device_id invalid" }, 400);
    }

    const ip = getClientIp(request);
    const rlIdent = await enforceRateLimit(env.DB, `login:${ip}:${identifier}`, 8, 5 * 60 * 1000, true);
    if (!rlIdent.allowed) return rateLimitResponse(rlIdent.retryAfterSec, "Prea multe încercări de autentificare. Așteaptă 5 minute.");
    const rlIp = await enforceRateLimit(env.DB, `login_ip:${ip}`, 25, 5 * 60 * 1000, true);
    if (!rlIp.allowed) return rateLimitResponse(rlIp.retryAfterSec);

    let acc = await env.DB.prepare("SELECT * FROM accounts WHERE identifier = ?").bind(identifier).first();
    if (!acc) {
      const code = normalizeLookupCode(rawIdent);
      acc = await env.DB.prepare("SELECT * FROM accounts WHERE account_code = ?").bind(code).first();
    }
    if (!acc || !acc.pin_hash) {
      return jsonResponse({ error: "Cont inexistent sau fără PIN configurat." }, 401);
    }
    const okPin = await verifyPin(pin, acc.pin_hash);
    if (!okPin) {
      return jsonResponse({ error: "PIN incorect." }, 401);
    }
    if (acc.status === "banned" || acc.status === "suspended") {
      return jsonResponse({ error: "Acest cont a fost blocat de administrator." }, 403);
    }

    const now = Date.now();
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
    const origin = new URL(request.url).origin;
    const hwInfo = await extractHardwareInfo(request, body);
    const slot = await ensureDeviceSlotForAccount(env.DB, acc, deviceId, deviceLabel, clientType);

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

    await upsertHardwareLock(env.DB, acc.id, slot.device.device_id, clientType || slot.device.client_type || "web", hwInfo);

    const token = await signAccountSessionToken(secret, {
      accountId: acc.id,
      deviceId: slot.device.device_id,
      sessionJti: slot.device.session_jti,
      expiresAt: now + 30 * DAY_MS,
    });

    return jsonResponse({
      ok: true,
      session_token: token,
      account: buildPublicAccountObj(acc, origin, now),
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare la autentificare" }, 400);
  }
}
