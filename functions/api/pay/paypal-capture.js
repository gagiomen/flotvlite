import {
  PLAN_DAYS,
  computeAccountStatus,
  creditAccountFromPayment,
  getPayPalAccessToken,
  getPayPalBaseUrl,
  handleOptions,
  jsonResponse,
  resolvePlanPricing,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    const body = await request.json();
    const orderId = String(body.order_id || "").trim();
    if (!orderId) return jsonResponse({ error: "order_id lipsă" }, 400);

    const token = await getPayPalAccessToken(env);
    const base = getPayPalBaseUrl(env);

    const capRes = await fetch(`${base}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });
    const capData = await capRes.json();
    if (!capRes.ok) {
      return jsonResponse({ error: capData.message || "Capture failed", details: capData }, 502);
    }
    if (capData.status !== "COMPLETED") {
      return jsonResponse({ error: `PayPal status: ${capData.status}` }, 400);
    }

    const unit = (capData.purchase_units && capData.purchase_units[0]) || {};
    const capture = unit.payments && unit.payments.captures && unit.payments.captures[0];
    const customRaw = unit.custom_id || (capture && capture.custom_id) || "";
    const [accountId, planKey = "family", promoCode = "", durationKey = "1m"] = customRaw.split("|");
    if (!accountId) {
      return jsonResponse({ error: "custom_id missing in PayPal response" }, 400);
    }

    const pricing = resolvePlanPricing(planKey, promoCode, durationKey);
    const txId = (capture && capture.id) || capData.id;
    const amt = capture && capture.amount ? `${capture.amount.value} ${capture.amount.currency_code}` : `${pricing.priceRon} RON`;
    const cur = (capture && capture.amount && capture.amount.currency_code) || "EUR";

    const res = await creditAccountFromPayment(env.DB, {
      accountId,
      provider: "paypal",
      externalTxId: `PP:${txId}`,
      planKey: pricing.key,
      promoCode: pricing.promoCode,
      amountRon: pricing.priceRon,
      currency: cur,
      amountCharged: amt,
      days: Number(pricing.days || PLAN_DAYS),
      note: `PayPal Capture ${txId} (${pricing.name} • ${pricing.durationLabel})`,
    });

    const now = Date.now();
    const st = computeAccountStatus(res.account, now);
    return jsonResponse({
      ok: true,
      already_credited: res.alreadyCredited,
      account_code: res.account.account_code,
      plan: res.account.plan,
      expires_at: Number(res.account.expires_at),
      days_left: st.daysLeft,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Capture error" }, 500);
  }
}
