import {
  enforceRateLimit,
  escapeTelegramHtml,
  findAccountByAnyCode,
  getClientIp,
  handleOptions,
  jsonResponse,
  randomId,
  rateLimitResponse,
  resolvePlanPricing,
  sendTelegramNotification,
} from "../_shared.js";

const PROVIDERS = {
  revolut: { prefix: "rev", label: "Revolut" },
  paypal_me: { prefix: "ppm", label: "PayPal.me" },
  transfer: { prefix: "trf", label: "Revolut / PayPal" },
};

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    const body = await request.json();
    const rawCode = String(body.account_code || body.pairing_code || "").trim();
    const senderName = String(body.sender_name || "").trim().slice(0, 60);
    const planKey = String(body.plan || "family").trim().toLowerCase();
    const promoCode = String(body.promo_code || "").trim().toUpperCase();
    const durationKey = String(body.duration || "1m").trim().toLowerCase();
    const provider = PROVIDERS[body.provider] ? body.provider : "transfer";
    const cfg = PROVIDERS[provider];

    if (!rawCode) return jsonResponse({ error: "ID-ul contului lipsește" }, 400);

    const ip = getClientIp(request);
    const rl = await enforceRateLimit(env.DB, `pay_intent:${ip}`, 6, 10 * 60 * 1000, true);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

    const acc = await findAccountByAnyCode(env.DB, rawCode);
    if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);

    const pricing = resolvePlanPricing(planKey, promoCode, durationKey);
    const now = Date.now();

    // Avoid duplicate pending spam within 2 mins for exact same account & plan & amount
    const recent = await env.DB
      .prepare("SELECT id FROM payments WHERE account_id = ? AND plan = ? AND amount_ron = ? AND pending_verification = 1 AND status = 'pending' AND created_at > ?")
      .bind(acc.id, pricing.key, pricing.priceRon, now - 2 * 60 * 1000)
      .first();

    if (recent) {
      return jsonResponse({ ok: true, payment_id: recent.id, already_reported: true, account_code: acc.account_code });
    }

    const payId = randomId(cfg.prefix);
    const charged = `${pricing.priceRon} RON (~${pricing.priceEur} EUR)`;
    const senderInfo = senderName ? ` • Plătitor: ${senderName}` : "";
    const promoInfo = pricing.promoValid ? ` • Promo: ${pricing.promoCode}` : "";
    const note = `${cfg.label} • ${pricing.name} ${pricing.durationLabel} (${pricing.maxDevices} dev • ${pricing.days} zile)${promoInfo}${senderInfo}`;

    await env.DB
      .prepare(
        "INSERT INTO payments (id, account_id, license_id, provider, external_tx_id, plan, promo_code, amount_ron, currency, amount_charged, status, pending_verification, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'RON', ?, 'pending', 1, ?, ?)"
      )
      .bind(
        payId,
        acc.id,
        acc.id,
        provider,
        `${cfg.prefix.toUpperCase()}:${payId}`,
        pricing.key,
        pricing.promoValid ? pricing.promoCode : null,
        pricing.priceRon,
        charged,
        note,
        now
      )
      .run();

    const origin = new URL(request.url).origin;
    const tgRes = await sendTelegramNotification(
      env,
      `💳 <b>Notificare plată nouă Flo Lite TV 5.0</b>\n` +
        `🆔 Cont: <code>#${escapeTelegramHtml(acc.account_code)}</code>${acc.identifier ? ` (${escapeTelegramHtml(acc.identifier)})` : ""}\n` +
        `📦 Pachet: <b>${escapeTelegramHtml(pricing.name)}</b> • ${escapeTelegramHtml(pricing.durationLabel)} (${pricing.days} zile, ${pricing.maxDevices} dispozitiv${pricing.maxDevices > 1 ? "e" : ""})\n` +
        `💵 Sumă: <b>${pricing.priceRon} lei</b> (~${pricing.priceEur} €)${pricing.promoValid ? ` [Promo: ${escapeTelegramHtml(pricing.promoCode)}]` : ""}\n` +
        `🏦 Metodă: ${escapeTelegramHtml(cfg.label)}${senderName ? `\n👤 Nume/Detalii: ${escapeTelegramHtml(senderName)}` : ""}\n` +
        `🔗 <a href="${origin}/admin">Deschide Admin pentru activare 1-click</a>`
    );

    return jsonResponse({
      ok: true,
      payment_id: payId,
      account_code: acc.account_code,
      plan: pricing.key,
      status: "pending",
      pending_verification: true,
      telegram_sent: Boolean(tgRes.sent),
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Error" }, 400);
  }
}
