import {
  DAY_MS,
  ensureTelemetryTable,
  handleOptions,
  isAdminAuthorized,
  jsonResponse,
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
  const fiveMinAgo = now - 5 * 60 * 1000;
  const expiringCutoff = now + 3 * DAY_MS;

  await ensureTelemetryTable(env.DB);

  const [
    totalRow,
    paidRow,
    trialRow,
    trialPendingRow,
    expiringRow,
    blockedRow,
    pendingPayRow,
    reportsRow,
    onlineRow,
  ] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS c FROM accounts").first(),
    env.DB
      .prepare(
        `SELECT COUNT(*) AS total_paid,
                COALESCE(SUM(CASE WHEN LOWER(COALESCE(plan, '')) = 'solo' THEN 1 ELSE 0 END), 0) AS solo_cnt,
                COALESCE(SUM(CASE WHEN LOWER(COALESCE(plan, '')) IN ('family', 'founding') THEN 1 ELSE 0 END), 0) AS family_cnt
         FROM accounts
         WHERE status = 'active' AND expires_at > ?`
      )
      .bind(now)
      .first(),
    env.DB
      .prepare("SELECT COUNT(*) AS c FROM accounts WHERE status = 'trial' AND expires_at > ?")
      .bind(now)
      .first(),
    env.DB
      .prepare("SELECT COUNT(*) AS c FROM accounts WHERE status = 'trial_pending'")
      .first(),
    env.DB
      .prepare("SELECT COUNT(*) AS c FROM accounts WHERE status IN ('active', 'trial') AND expires_at > ? AND expires_at <= ?")
      .bind(now, expiringCutoff)
      .first(),
    env.DB
      .prepare("SELECT COUNT(*) AS c FROM accounts WHERE status IN ('banned', 'suspended')")
      .first(),
    env.DB
      .prepare("SELECT COUNT(*) AS c FROM payments WHERE status = 'pending' AND pending_verification = 1")
      .first(),
    env.DB
      .prepare("SELECT COUNT(*) AS c FROM stream_reports WHERE status = 'open'")
      .first(),
    env.DB
      .prepare(
        `SELECT COUNT(DISTINCT account_id) AS acc_cnt,
                COUNT(DISTINCT device_id) AS dev_cnt
         FROM (
           SELECT account_id, device_id FROM account_devices WHERE last_seen_at >= ? AND client_type != 'web' AND device_id NOT LIKE 'WEB-%'
           UNION ALL
           SELECT account_id, device_id FROM device_telemetry WHERE last_seen_at >= ? AND platform != 'Web' AND device_id NOT LIKE 'WEB-%'
         )`
      )
      .bind(fiveMinAgo, fiveMinAgo)
      .first(),
  ]);

  const activeTrialStarted = Number((trialRow && trialRow.c) || 0);
  const trialPendingUsers = Number((trialPendingRow && trialPendingRow.c) || 0);

  return jsonResponse({
    totalUsers: Number((totalRow && totalRow.c) || 0),
    activePaidUsers: Number((paidRow && paidRow.total_paid) || 0),
    activePaidSolo: Number((paidRow && paidRow.solo_cnt) || 0),
    activePaidFamily: Number((paidRow && paidRow.family_cnt) || 0),
    activeTrialUsers: activeTrialStarted + trialPendingUsers,
    activeTrialStarted,
    trialPendingUsers,
    expiringSoonCount: Number((expiringRow && expiringRow.c) || 0),
    blockedUsersCount: Number((blockedRow && blockedRow.c) || 0),
    pendingPaymentsCount: Number((pendingPayRow && pendingPayRow.c) || 0),
    openReportsCount: Number((reportsRow && reportsRow.c) || 0),
    onlineNowCount: Number((onlineRow && onlineRow.acc_cnt) || 0),
    onlineDevicesCount: Number((onlineRow && onlineRow.dev_cnt) || 0),
    server_time: now,
  });
}
