import {
  enforceRateLimit,
  escapeTelegramHtml,
  extractBearerOrParamToken,
  getClientIp,
  handleOptions,
  jsonResponse,
  randomId,
  rateLimitResponse,
  sendTelegramNotification,
  verifySessionToken,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    const body = await request.json();
    const channelName = String(body.channel_name || "").trim().slice(0, 100);
    const channelId = String(body.channel_id || "").trim().slice(0, 120);
    const streamUrl = String(body.stream_url || "").trim().slice(0, 400);
    const platform = String(body.platform || "web").trim().slice(0, 20);
    const reason = String(body.reason || "Stream nefuncțional / întrerupt").trim().slice(0, 160);
    const deviceId = String(body.device_id || "").trim().slice(0, 128);

    if (!channelName) {
      return jsonResponse({ error: "channel_name lipsă" }, 400);
    }

    const ip = getClientIp(request);
    const rl = await enforceRateLimit(env.DB, `report:${ip}`, 6, 10 * 60 * 1000, true);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

    const token = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
    const verified = token ? await verifySessionToken(secret, token) : null;
    const accountId = verified ? verified.accountId : "";
    const now = Date.now();
    const repId = randomId("rep");

    await env.DB
      .prepare(
        "INSERT INTO stream_reports (id, account_id, device_id, platform, channel_id, channel_name, stream_url, reason, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)"
      )
      .bind(repId, accountId, deviceId, platform, channelId, channelName, streamUrl, reason, now)
      .run();

    await sendTelegramNotification(
      env,
      `⚠️ <b>Canal raportat (${escapeTelegramHtml(platform.toUpperCase())})</b>\n📺 Canal: <b>${escapeTelegramHtml(channelName)}</b>\n📝 Motiv: ${escapeTelegramHtml(reason)}\n🔗 URL: <code>${escapeTelegramHtml(streamUrl || "-")}</code>`
    );

    return jsonResponse({ ok: true, report_id: repId });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare raportare canal" }, 400);
  }
}
