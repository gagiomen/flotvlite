import {
  computeAccountStatus,
  createOrGetDeviceAccount,
  extractBearerOrParamToken,
  extractHardwareInfo,
  handleOptions,
  jsonResponse,
  recordDeviceTelemetry,
  startTrialIfPending,
  upsertHardwareLock,
  verifySessionToken,
} from "../_shared.js";
import { buildPublicAccountObj } from "../auth/register.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    const body = await request.json().catch(() => ({}));
    const token = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
    const deviceId = String(body.device_id || "").trim();
    const hwInfo = await extractHardwareInfo(request, body);
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
    const now = Date.now();
    const origin = new URL(request.url).origin;

    let acc = null;
    let verifiedDevId = "";
    if (token) {
      const verified = await verifySessionToken(secret, token);
      if (verified) {
        verifiedDevId = verified.deviceId || "";
        acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(verified.accountId).first();
        if (acc && verified.deviceId && verified.sessionJti) {
          const dev = await env.DB
            .prepare("SELECT session_jti, client_type FROM account_devices WHERE account_id = ? AND device_id = ?")
            .bind(acc.id, verified.deviceId)
            .first();
          if (!dev || dev.session_jti !== verified.sessionJti) {
            return jsonResponse({ ok: false, playable: false, revoked: true, error: "Dispozitiv deconectat" }, 403);
          }
          await upsertHardwareLock(env.DB, acc.id, verified.deviceId, dev.client_type || "web", hwInfo);
        }
      }
    }

    if (!acc && deviceId.length >= 8) {
      const ctype = deviceId.startsWith("WEB-") ? "web" : deviceId.startsWith("MOB-") ? "mobile" : "tv";
      const created = await createOrGetDeviceAccount(env.DB, deviceId, "Dispozitiv", ctype, hwInfo);
      acc = created.account;
    }

    if (!acc) return jsonResponse({ error: "Sesiune lipsă" }, 401);

    // Start the strict 48h timer ONLY when user actually initiates Playback!
    acc = await startTrialIfPending(env.DB, acc, now);
    await recordDeviceTelemetry(env, request, {
      accountId: acc.id,
      deviceId: verifiedDevId || deviceId,
      body,
      now,
    });
    const st = computeAccountStatus(acc, now);

    if (!st.playable) {
      return jsonResponse(
        {
          ok: false,
          playable: false,
          locked: true,
          account: buildPublicAccountObj(acc, origin, now),
          error: st.effectiveStatus === "banned" ? "Cont blocat" : "Trial-ul de 48h sau abonamentul a expirat",
        },
        403
      );
    }

    return jsonResponse({
      ok: true,
      playable: true,
      locked: false,
      account: buildPublicAccountObj(acc, origin, now),
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Playback check failed" }, 400);
  }
}
