import {
  extractBearerOrParamToken,
  handleOptions,
  hashPin,
  isValidIdentifier,
  isValidPin,
  jsonResponse,
  normalizeIdentifier,
  verifySessionToken,
} from "../_shared.js";
import { buildPublicAccountObj } from "./register.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    const body = await request.json();
    const token = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
    const verified = await verifySessionToken(secret, token);
    if (!verified) return jsonResponse({ error: "Sesiune invalidă" }, 401);

    const acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(verified.accountId).first();
    if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);

    const identifier = normalizeIdentifier(body.identifier);
    const pin = String(body.pin || "").trim();
    if (!isValidIdentifier(identifier)) {
      return jsonResponse({ error: "Introdu un email sau username valid (min. 3 caractere)." }, 400);
    }
    if (!isValidPin(pin)) {
      return jsonResponse({ error: "PIN-ul trebuie să aibă 4–6 cifre." }, 400);
    }

    const dup = await env.DB
      .prepare("SELECT id FROM accounts WHERE identifier = ? AND id != ?")
      .bind(identifier, acc.id)
      .first();
    if (dup) {
      return jsonResponse({ error: "Acest email/username este folosit deja de alt cont." }, 409);
    }

    const now = Date.now();
    const pinHash = await hashPin(pin);
    await env.DB
      .prepare("UPDATE accounts SET identifier = ?, pin_hash = ?, updated_at = ? WHERE id = ?")
      .bind(identifier, pinHash, now, acc.id)
      .run();

    const updated = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(acc.id).first();
    return jsonResponse({
      ok: true,
      account: buildPublicAccountObj(updated, new URL(request.url).origin, now),
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare salvare profil" }, 400);
  }
}
