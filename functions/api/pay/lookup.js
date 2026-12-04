import {
  PLANS,
  PROMO_CODES,
  computeAccountStatus,
  findAccountByAnyCode,
  handleOptions,
  jsonResponse,
  resolveEffectiveMaxDevices,
  resolvePlanPricing,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  const url = new URL(request.url);
  const code = (url.searchParams.get("code") || "").trim();
  if (!code) return jsonResponse({ error: "Cod cont lipsă" }, 400);

  let acc = await findAccountByAnyCode(env.DB, code);
  if (!acc) {
    acc = await env.DB.prepare("SELECT * FROM accounts WHERE identifier = ?").bind(code.toLowerCase()).first();
  }
  if (!acc) {
    return jsonResponse({ error: "Cont negăsit. Verifică ID-ul contului (ex: FLO1024) sau emailul." }, 404);
  }

  const now = Date.now();
  const st = computeAccountStatus(acc, now);
  const plan = url.searchParams.get("plan") || "family";
  const promo = url.searchParams.get("promo") || "";
  const duration = url.searchParams.get("duration") || "1m";
  const selectedPricing = resolvePlanPricing(plan, promo, duration);

  const pendingRow = await env.DB
    .prepare("SELECT id, plan, amount_charged, created_at FROM payments WHERE account_id = ? AND pending_verification = 1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1")
    .bind(acc.id)
    .first();

  return jsonResponse({
    account_id: acc.id,
    account_code: acc.account_code,
    pairing_code: acc.account_code,
    legacy_pairing_code: acc.legacy_pairing_code || "",
    identifier: acc.identifier || "",
    licensed: st.playable,
    status: st.effectiveStatus,
    plan: acc.plan || "trial",
    max_devices: resolveEffectiveMaxDevices(acc),
    trial_started: st.trialStarted,
    expires_at: acc.expires_at ? Number(acc.expires_at) : null,
    ms_left: st.msLeft,
    hours_left: st.hoursLeft,
    mins_left: st.minsLeft,
    days_left: st.daysLeft,
    plans: PLANS,
    promo_codes: Object.keys(PROMO_CODES),
    selected_pricing: selectedPricing,
    pending_payment: pendingRow || null,
    paypal_enabled: Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET),
    paypal_me_handle: env.PAYPAL_ME_HANDLE || "gagiomen",
    revolut_handle: env.REVOLUT_HANDLE || "floringagiu",
    paypal_currency: env.PAYPAL_CURRENCY || "EUR",
  });
}
