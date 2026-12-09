import {
  ensureAuthAndTrialSchema,
  extractBearerOrParamToken,
  handleOptions,
  hashPassword,
  hashPin,
  isValidEmail,
  isValidIdentifier,
  isValidPassword,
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
    await ensureAuthAndTrialSchema(env.DB);
    const body = await request.json();
    const token = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
    const verified = await verifySessionToken(secret, token);
    if (!verified) return jsonResponse({ error: "Sesiune invalidă" }, 401);

    const acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(verified.accountId).first();
    if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);

    const rawIdent = body.email !== undefined && String(body.email || "").trim() ? body.email : body.identifier;
    const identifier = normalizeIdentifier(rawIdent);
    const email = isValidEmail(identifier) ? identifier : (acc.email || null);
    const rawPassword = body.password !== undefined ? String(body.password) : "";
    const rawPin = body.pin !== undefined ? String(body.pin).trim() : "";
    const usingPassword = body.password !== undefined || (rawPin && !isValidPin(rawPin));
    const secretValue = body.password !== undefined ? rawPassword : rawPin;

    if (!isValidIdentifier(identifier)) {
      return jsonResponse({ error: "Introdu un email sau username valid (min. 3 caractere)." }, 400);
    }
    if (usingPassword) {
      if (!isValidPassword(secretValue)) {
        return jsonResponse({ error: "Parola trebuie să conțină minim 6 caractere." }, 400);
      }
    } else if (!isValidPin(secretValue)) {
      return jsonResponse({ error: "Parola trebuie să aibă minim 6 caractere (sau PIN din 4–6 cifre)." }, 400);
    }

    const dup = await env.DB
      .prepare("SELECT id FROM accounts WHERE (identifier = ? OR (email IS NOT NULL AND email = ?)) AND id != ?")
      .bind(identifier, email || identifier, acc.id)
      .first();
    if (dup) {
      return jsonResponse({ error: "Acest email/username este folosit deja de alt cont." }, 409);
    }

    const now = Date.now();
    const passwordHash = usingPassword ? await hashPassword(secretValue) : acc.password_hash;
    const pinHash = !usingPassword ? await hashPin(secretValue) : acc.pin_hash;
    await env.DB
      .prepare("UPDATE accounts SET identifier = ?, email = ?, password_hash = ?, pin_hash = ?, updated_at = ? WHERE id = ?")
      .bind(identifier, email, passwordHash, pinHash, now, acc.id)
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
