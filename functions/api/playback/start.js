import {
  claimAndroidTrialIfEligible,
  computeAccountStatus,
  ensureAuthAndTrialSchema,
  extractBearerOrParamToken,
  extractDeviceFingerprint,
  extractHardwareInfo,
  getClientIp,
  handleOptions,
  isAndroidClientRequest,
  jsonResponse,
  recordDeviceTelemetry,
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
    await ensureAuthAndTrialSchema(env.DB);
    const body = await request.json().catch(() => ({}));
    const token = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
    const deviceId = String(body.device_id || "").trim();
    const hwInfo = await extractHardwareInfo(request, body);
    const fp = extractDeviceFingerprint(request, body);
    const isAndroid = isAndroidClientRequest(request, body);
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

    if (!acc) {
      return jsonResponse({ ok: false, authenticated: false, requireAuth: true, playable: false, locked: true, error: "Autentificare necesară" }, 401);
    }

    if (acc.status === "trial_pending" && isAndroid && fp.length >= 10) {
      const claimRes = await claimAndroidTrialIfEligible(env.DB, acc, {
        deviceFingerprint: fp,
        rawIp: getClientIp(request),
        ipHash: hwInfo.ipHash,
        now,
      });
      acc = claimRes.account;
    }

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
          authenticated: true,
          requireAuth: false,
          playable: false,
          locked: true,
          account: buildPublicAccountObj(acc, origin, now),
          error: st.effectiveStatus === "banned"
            ? "Cont blocat"
            : st.trialPending
            ? "Conectează contul într-o aplicație Android TV / Mobile pentru a activa trial-ul."
            : "Trial-ul gratuit sau abonamentul a expirat",
        },
        403
      );
    }

    return jsonResponse({
      ok: true,
      authenticated: true,
      requireAuth: false,
      playable: true,
      locked: false,
      account: buildPublicAccountObj(acc, origin, now),
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Playback check failed" }, 400);
  }
}
