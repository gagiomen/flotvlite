import {
  extractBearerOrParamToken,
  handleOptions,
  jsonResponse,
  resolveEffectiveMaxDevices,
  verifySessionToken,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  const token = extractBearerOrParamToken(request);
  const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
  const verified = await verifySessionToken(secret, token);
  if (!verified) return jsonResponse({ error: "Sesiune invalidă" }, 401);

  const acc = await env.DB.prepare("SELECT id, account_code, plan, max_devices FROM accounts WHERE id = ?")
    .bind(verified.accountId)
    .first();
  if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);

  await env.DB
    .prepare("DELETE FROM account_devices WHERE account_id = ? AND (client_type = 'web' OR device_id LIKE 'WEB-%')")
    .bind(acc.id)
    .run();

  const rows = await env.DB
    .prepare("SELECT id, device_id, device_label, client_type, last_seen_at, created_at FROM account_devices WHERE account_id = ? AND client_type != 'web' AND device_id NOT LIKE 'WEB-%' ORDER BY last_seen_at DESC")
    .bind(acc.id)
    .all();

  return jsonResponse({
    account_code: acc.account_code,
    plan: acc.plan,
    max_devices: resolveEffectiveMaxDevices(acc),
    devices: (rows.results || []).map((d) => ({
      device_id: d.device_id,
      device_label: d.device_label,
      client_type: d.client_type,
      last_seen_at: Number(d.last_seen_at),
      is_current: d.device_id === verified.deviceId,
    })),
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    const body = await request.json();
    const token = extractBearerOrParamToken(request) || String(body.manage_token || body.session_token || "").trim();
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
    const verified = await verifySessionToken(secret, token);
    if (!verified) return jsonResponse({ error: "Sesiune invalidă sau expirată" }, 401);

    const targetDeviceId = String(body.target_device_id || body.device_id || "").trim();
    if (!targetDeviceId) return jsonResponse({ error: "target_device_id lipsă" }, 400);

    await env.DB
      .prepare("DELETE FROM account_devices WHERE account_id = ? AND device_id = ?")
      .bind(verified.accountId, targetDeviceId)
      .run();

    const rows = await env.DB
      .prepare("SELECT device_id, device_label, client_type, last_seen_at FROM account_devices WHERE account_id = ? AND client_type != 'web' AND device_id NOT LIKE 'WEB-%' ORDER BY last_seen_at DESC")
      .bind(verified.accountId)
      .all();

    return jsonResponse({
      ok: true,
      removed_device_id: targetDeviceId,
      devices: rows.results || [],
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare deconectare dispozitiv" }, 400);
  }
}
