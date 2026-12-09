import {
  computeAccountStatus,
  ensureTelemetryTable,
  handleOptions,
  isAdminAuthorized,
  jsonResponse,
  normalizePlatformLabel,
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
  const tenMinAgo = now - 10 * 60 * 1000;

  await ensureTelemetryTable(env.DB);

  const [telRes, devOnlyRes] = await Promise.all([
    env.DB
      .prepare(
        `SELECT t.device_id, t.account_id, t.device_model, t.platform, t.app_version, t.current_stream, t.last_ip, t.last_seen_at,
                a.account_code, a.identifier, a.plan, a.status, a.expires_at, a.trial_started_at,
                d.device_label, d.client_type
         FROM device_telemetry t
         JOIN accounts a ON a.id = t.account_id
         LEFT JOIN account_devices d ON d.device_id = t.device_id AND d.account_id = t.account_id
         WHERE t.last_seen_at >= ? AND t.platform != 'Web' AND t.device_id NOT LIKE 'WEB-%'
         ORDER BY t.last_seen_at DESC
         LIMIT 200`
      )
      .bind(tenMinAgo)
      .all(),
    env.DB
      .prepare(
        `SELECT d.device_id, d.account_id, d.device_label, d.client_type, d.last_seen_at,
                a.account_code, a.identifier, a.plan, a.status, a.expires_at, a.trial_started_at
         FROM account_devices d
         JOIN accounts a ON a.id = d.account_id
         LEFT JOIN device_telemetry t ON t.device_id = d.device_id
         WHERE d.last_seen_at >= ? AND d.client_type != 'web' AND d.device_id NOT LIKE 'WEB-%' AND t.device_id IS NULL
         ORDER BY d.last_seen_at DESC
         LIMIT 200`
      )
      .bind(tenMinAgo)
      .all(),
  ]);

  const items = [];
  const seen = new Set();

  for (const r of [...(telRes.results || []), ...(devOnlyRes.results || [])]) {
    const key = `${r.account_id}::${r.device_id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const st = computeAccountStatus(r, now);
    const platform = normalizePlatformLabel(r.platform || r.client_type || "", r.device_id);
    items.push({
      accountId: r.account_id,
      accountCode: r.account_code || "",
      identifier: r.identifier || "",
      plan: r.plan || "trial",
      accountStatus: st.effectiveStatus,
      daysLeft: st.daysLeft,
      deviceId: r.device_id,
      deviceModel: r.device_model || r.device_label || platform,
      platform,
      appVersion: r.app_version || "",
      currentStream: r.current_stream || "În meniu",
      lastIp: r.last_ip || "",
      lastSeenAt: Number(r.last_seen_at || 0),
    });
  }

  items.sort((a, b) => b.lastSeenAt - a.lastSeenAt);

  return jsonResponse({
    active: items,
    count: items.length,
    windowMinutes: 10,
    server_time: now,
  });
}
