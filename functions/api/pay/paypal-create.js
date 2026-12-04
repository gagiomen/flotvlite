import {
  PLAN_DAYS,
  findAccountByAnyCode,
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
    const rawCode = String(body.account_code || body.pairing_code || "").trim();
    const planKey = String(body.plan || "family").trim();
    const promoCode = String(body.promo_code || "").trim();
    const durationKey = String(body.duration || "1m").trim();
    if (!rawCode) return jsonResponse({ error: "account_code lipsă" }, 400);

    const acc = await findAccountByAnyCode(env.DB, rawCode);
    if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);

    const pricing = resolvePlanPricing(planKey, promoCode, durationKey);
    const token = await getPayPalAccessToken(env);
    const base = getPayPalBaseUrl(env);
    const currency = env.PAYPAL_CURRENCY || "EUR";
    const origin = new URL(request.url).origin;

    const customPayload = `${acc.id}|${pricing.key}|${pricing.promoCode || ""}|${pricing.durationKey || "1m"}`;
    const orderRes = await fetch(`${base}/v2/checkout/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [
          {
            reference_id: acc.account_code,
            custom_id: customPayload,
            description: `Flo Lite TV 5.0 - ${pricing.name} ${pricing.durationLabel} (${pricing.days} zile, ${pricing.priceRon} lei) (#${acc.account_code})`,
            amount: {
              currency_code: currency,
              value: currency === "RON" ? String(pricing.priceRon) : String(pricing.priceEur),
            },
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: "Flo Lite TV",
              shipping_preference: "NO_SHIPPING",
              user_action: "PAY_NOW",
              return_url: `${origin}/pay?code=${encodeURIComponent(acc.account_code)}&pp=return`,
              cancel_url: `${origin}/pay?code=${encodeURIComponent(acc.account_code)}&pp=cancel`,
            },
          },
        },
      }),
    });

    const orderData = await orderRes.json();
    if (!orderRes.ok) {
      return jsonResponse({ error: orderData.message || "PayPal create order failed", details: orderData }, 502);
    }

    const approveLink = (orderData.links || []).find((l) => l.rel === "payer-action" || l.rel === "approve");
    return jsonResponse({
      order_id: orderData.id,
      approve_url: approveLink ? approveLink.href : null,
      status: orderData.status,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "PayPal error" }, 500);
  }
}
