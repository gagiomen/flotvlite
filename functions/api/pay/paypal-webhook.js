import {
  PLAN_DAYS,
  creditAccountFromPayment,
  jsonResponse,
  resolvePlanPricing,
  verifyPayPalWebhook,
} from "../_shared.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  let eventObj;
  try {
    eventObj = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  const verified = await verifyPayPalWebhook(env, request, eventObj);
  if (!verified) {
    return jsonResponse({ error: "Invalid PayPal webhook signature" }, 401);
  }

  const eventType = eventObj.event_type || "";
  if (eventType !== "PAYMENT.CAPTURE.COMPLETED" && eventType !== "CHECKOUT.ORDER.COMPLETED") {
    return jsonResponse({ received: true, ignored: eventType });
  }

  const resource = eventObj.resource || {};
  let customRaw = resource.custom_id || "";
  let txId = resource.id || eventObj.id;
  let cur = "EUR";
  let amt = "";

  if (resource.amount && resource.amount.value) {
    cur = resource.amount.currency_code || "EUR";
    amt = `${resource.amount.value} ${cur}`;
  }

  if (!customRaw && Array.isArray(resource.purchase_units) && resource.purchase_units[0]) {
    const u = resource.purchase_units[0];
    customRaw = u.custom_id || "";
    const cap = u.payments && u.payments.captures && u.payments.captures[0];
    if (cap) {
      txId = cap.id || txId;
      customRaw = customRaw || cap.custom_id || "";
      if (cap.amount) {
        cur = cap.amount.currency_code || cur;
        amt = `${cap.amount.value} ${cur}`;
      }
    }
  }

  const [accountId, planKey = "family", promoCode = "", durationKey = "1m"] = String(customRaw).split("|");
  if (!accountId) {
    return jsonResponse({ error: "Missing custom_id in webhook" }, 400);
  }

  const pricing = resolvePlanPricing(planKey, promoCode, durationKey);
  const res = await creditAccountFromPayment(env.DB, {
    accountId,
    provider: "paypal",
    externalTxId: `PP:${txId}`,
    planKey: pricing.key,
    promoCode: pricing.promoCode,
    amountRon: pricing.priceRon,
    currency: cur,
    amountCharged: amt || `${pricing.priceRon} RON`,
    days: Number(pricing.days || PLAN_DAYS),
    note: `Webhook ${eventType} (${txId} • ${pricing.durationLabel})`,
  });

  return jsonResponse({
    ok: true,
    already_credited: res.alreadyCredited,
    account_id: accountId,
  });
}
