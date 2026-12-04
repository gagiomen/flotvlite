import {
  computeAccountStatus,
  createOrGetDeviceAccount,
  creditAccountFromPayment,
  enforceRateLimit,
  extractBearerOrParamToken,
  findAccountByAnyCode,
  getClientIp,
  handleOptions,
  jsonResponse,
  rateLimitResponse,
  resolvePlanPricing,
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
    const deviceId = String(body.device_id || "").trim();
    const lookupCode = String(body.account_code || body.pairing_code || "").trim();
    const voucherCode = String(body.code || "").trim().toUpperCase();
    const token = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";

    if (!voucherCode || voucherCode.length < 4) {
      return jsonResponse({ error: "Cod de activare invalid" }, 400);
    }

    const ip = getClientIp(request);
    const rl = await enforceRateLimit(env.DB, `redeem:${ip}`, 8, 10 * 60 * 1000, true);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, "Prea multe coduri greșite. Încearcă din nou mai târziu.");

    let acc = null;
    if (token) {
      const verified = await verifySessionToken(secret, token);
      if (verified) {
        acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(verified.accountId).first();
      }
    }
    if (!acc && lookupCode) {
      acc = await findAccountByAnyCode(env.DB, lookupCode);
    }
    if (!acc && deviceId.length >= 8) {
      const created = await createOrGetDeviceAccount(env.DB, deviceId);
      acc = created.account;
    }
    if (!acc) {
      return jsonResponse({ error: "Cont sau dispozitiv negăsit" }, 404);
    }

    const voucher = await env.DB.prepare("SELECT * FROM activation_codes WHERE code = ?").bind(voucherCode).first();
    if (!voucher) {
      return jsonResponse({ error: "Cod de activare inexistent" }, 404);
    }
    if (voucher.status !== "unused") {
      return jsonResponse({ error: "Acest cod de activare a fost deja folosit" }, 409);
    }

    const now = Date.now();
    const claimRes = await env.DB
      .prepare("UPDATE activation_codes SET status = 'used', used_by_account_id = ?, used_by_license_id = ?, used_at = ? WHERE code = ? AND status = 'unused'")
      .bind(acc.id, acc.id, now, voucherCode)
      .run();

    if (!claimRes.meta || claimRes.meta.changes === 0) {
      return jsonResponse({ error: "Codul a fost deja revendicat" }, 409);
    }

    const pricing = resolvePlanPricing(voucher.plan || "family", "");
    const res = await creditAccountFromPayment(env.DB, {
      accountId: acc.id,
      provider: "voucher",
      externalTxId: `VOUCHER:${voucherCode}`,
      planKey: pricing.key,
      amountRon: pricing.priceRon,
      currency: "RON",
      amountCharged: `${pricing.priceRon} RON (Voucher)`,
      days: Number(voucher.days || 30),
      note: `Activare prin cod ${voucherCode} (${pricing.name})`,
    });

    const st = computeAccountStatus(res.account, now);
    return jsonResponse({
      ok: true,
      licensed: st.playable,
      account_code: res.account.account_code,
      plan: res.account.plan,
      days_added: Number(voucher.days || 30),
      expires_at: Number(res.account.expires_at),
      days_left: st.daysLeft,
      hours_left: st.hoursLeft,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Redeem failed" }, 400);
  }
}
