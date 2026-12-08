import {
  PLANS,
  computeAccountStatus,
  createOrGetDeviceAccount,
  extractBearerOrParamToken,
  extractHardwareInfo,
  handleOptions,
  jsonResponse,
  recordDeviceTelemetry,
  verifySessionToken,
} from "../_shared.js";
import { buildPublicAccountObj } from "../auth/register.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  const url = new URL(request.url);
  const deviceId = (url.searchParams.get("device_id") || "").trim();
  const token = extractBearerOrParamToken(request);
  const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
  const now = Date.now();

  let acc = null;
  let revoked = false;
  let verifiedDevId = "";

  if (token) {
    const verified = await verifySessionToken(secret, token);
    if (verified) {
      verifiedDevId = verified.deviceId || "";
      acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(verified.accountId).first();
      if (acc && verified.deviceId) {
        const dev = await env.DB
          .prepare("SELECT session_jti FROM account_devices WHERE account_id = ? AND device_id = ?")
          .bind(acc.id, verified.deviceId)
          .first();
        if (!dev || (verified.sessionJti && dev.session_jti !== verified.sessionJti)) {
          revoked = true;
        }
      }
    }
  }

  if (revoked) {
    return jsonResponse({
      licensed: false,
      locked: true,
      revoked: true,
      status: "device_revoked",
      server_time: now,
      pay_url: `${url.origin}/pay`,
    });
  }

  if (!acc) {
    if (deviceId.length < 8) return jsonResponse({ error: "device_id sau session_token necesar" }, 400);
    const hwInfo = await extractHardwareInfo(request, {
      hardware_mac: url.searchParams.get("mac") || "",
      hardware_fp: url.searchParams.get("fp") || "",
    });
    const created = await createOrGetDeviceAccount(env.DB, deviceId, "Dispozitiv", deviceId.startsWith("WEB-") ? "web" : deviceId.startsWith("MOB-") ? "mobile" : "tv", hwInfo);
    acc = created.account;
  }

  const st = computeAccountStatus(acc, now);
  const accPub = buildPublicAccountObj(acc, url.origin, now);

  await recordDeviceTelemetry(env, request, {
    accountId: acc.id,
    deviceId: verifiedDevId || deviceId,
    now,
  });

  return jsonResponse({
    ...accPub,
    licensed: st.playable,
    locked: !st.playable,
    pairing_code: acc.account_code,
    server_time: now,
    price_ron: PLANS.family.priceRon,
    price_eur: PLANS.family.priceEur,
  });
}
