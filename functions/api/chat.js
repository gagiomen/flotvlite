import {
  computeAccountStatus,
  enforceRateLimit,
  extractBearerOrParamToken,
  getClientIp,
  handleOptions,
  isAdminAuthorized,
  jsonResponse,
  randomId,
  rateLimitResponse,
  verifySessionToken,
} from "./_shared.js";

const MAX_MSG_LEN = 300;
const MAX_NICK_LEN = 24;
const CHAT_HISTORY_LIMIT = 100;
const RATE_WINDOW_MS = 3000;

let _chatTableReady = false;

async function ensureChatTables(db) {
  if (_chatTableReady || !db) return;
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS chat_messages (
          id TEXT PRIMARY KEY,
          account_id TEXT,
          account_code TEXT,
          author_name TEXT NOT NULL,
          plan_badge TEXT NOT NULL DEFAULT 'Trial',
          is_admin INTEGER NOT NULL DEFAULT 0,
          is_pinned INTEGER NOT NULL DEFAULT 0,
          message TEXT NOT NULL,
          ip_hash TEXT,
          created_at INTEGER NOT NULL
        )`
      )
      .run();
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_chat_created ON chat_messages(created_at DESC)").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_chat_pinned ON chat_messages(is_pinned, created_at DESC)").run();
    _chatTableReady = true;
  } catch {
    // Best-effort DDL
  }
}

function sanitizePlainText(raw, maxLen = MAX_MSG_LEN) {
  const cleaned = String(raw || "")
    .replace(/[\x00-\x1F\x7F\u200B-\u200D\uFEFF<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!maxLen || cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen).trim();
}

async function hashIpShort(ip) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("flolite-chat:" + String(ip || "")));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 24);
}

function resolvePlanBadge(acc) {
  if (!acc) return "Trial";
  const st = computeAccountStatus(acc);
  if (acc.status === "active" && st.playable) {
    const plan = String(acc.plan || "").toLowerCase();
    if (plan === "solo") return "Solo";
    if (plan === "family" || plan === "founding") return "Family";
  }
  return "Trial";
}

function resolveAuthenticatedAuthor(acc, customNick = "") {
  const codeTag = `#${acc.account_code}`;
  if (customNick && customNick.length >= 2) {
    const clean = customNick.replace(/#?FLO\d+/gi, "").trim().slice(0, 18);
    if (clean.length >= 2) {
      return `${clean} (${codeTag})`;
    }
  }
  const ident = String(acc.identifier || "").trim();
  if (ident) {
    const base = ident.includes("@") ? ident.split("@")[0] : ident;
    const safeBase = sanitizePlainText(base, 18);
    if (safeBase.length >= 2 && safeBase.toUpperCase() !== String(acc.account_code).toUpperCase()) {
      return `${safeBase} (${codeTag})`;
    }
  }
  return codeTag;
}

function formatPublicMessage(row) {
  if (!row) return null;
  return {
    id: row.id,
    account_code: row.account_code || null,
    author_name: row.author_name,
    plan_badge: row.plan_badge || "Trial",
    is_admin: Boolean(row.is_admin),
    is_pinned: Boolean(row.is_pinned),
    message: row.message,
    created_at: Number(row.created_at),
  };
}

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  await ensureChatTables(env.DB);
  const isAdmin = isAdminAuthorized(request, env);

  const listRes = await env.DB
    .prepare(
      `SELECT id, account_code, author_name, plan_badge, is_admin, is_pinned, message, created_at
       FROM chat_messages
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .bind(CHAT_HISTORY_LIMIT)
    .all();

  const pinnedRow = await env.DB
    .prepare(
      `SELECT id, account_code, author_name, plan_badge, is_admin, is_pinned, message, created_at
       FROM chat_messages
       WHERE is_pinned = 1
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .first();

  const messages = (listRes.results || []).reverse().map(formatPublicMessage);

  return jsonResponse({
    ok: true,
    messages,
    pinned: formatPublicMessage(pinnedRow),
    is_admin: isAdmin,
    server_time: Date.now(),
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  await ensureChatTables(env.DB);

  try {
    const body = await request.json();
    const action = String(body.action || "send").trim().toLowerCase();
    const isAdmin = isAdminAuthorized(request, env);
    const now = Date.now();

    if (action === "auth_check") {
      if (!isAdmin) return jsonResponse({ error: "Cheie Admin invalidă." }, 401);
      return jsonResponse({ ok: true, is_admin: true });
    }

    if (action === "delete") {
      if (!isAdmin) return jsonResponse({ error: "Doar administratorul poate șterge mesaje." }, 401);
      const id = String(body.id || "").trim();
      if (!id) return jsonResponse({ error: "ID mesaj lipsă." }, 400);
      await env.DB.prepare("DELETE FROM chat_messages WHERE id = ?").bind(id).run();
      return jsonResponse({ ok: true, deleted: id });
    }

    if (action === "pin") {
      if (!isAdmin) return jsonResponse({ error: "Doar administratorul poate fixa anunțuri." }, 401);
      const id = String(body.id || "").trim();
      if (!id) return jsonResponse({ error: "ID mesaj lipsă." }, 400);
      const target = await env.DB.prepare("SELECT id FROM chat_messages WHERE id = ?").bind(id).first();
      if (!target) return jsonResponse({ error: "Mesajul nu a fost găsit." }, 404);
      await env.DB.prepare("UPDATE chat_messages SET is_pinned = 0 WHERE is_pinned = 1").run();
      await env.DB.prepare("UPDATE chat_messages SET is_pinned = 1 WHERE id = ?").bind(id).run();
      return jsonResponse({ ok: true, pinned_id: id });
    }

    if (action === "unpin") {
      if (!isAdmin) return jsonResponse({ error: "Doar administratorul poate anula fixarea." }, 401);
      await env.DB.prepare("UPDATE chat_messages SET is_pinned = 0 WHERE is_pinned = 1").run();
      return jsonResponse({ ok: true });
    }

    if (action === "pin_text") {
      if (!isAdmin) return jsonResponse({ error: "Doar administratorul poate publica anunțuri fixate." }, 401);
      const rawText = String(body.message || "");
      const cleanText = sanitizePlainText(rawText, MAX_MSG_LEN);
      if (!cleanText) return jsonResponse({ error: "Scrie textul anunțului." }, 400);
      if (rawText.trim().length > MAX_MSG_LEN) {
        return jsonResponse({ error: `Mesajul poate avea maxim ${MAX_MSG_LEN} de caractere.` }, 400);
      }
      const authorName = sanitizePlainText(body.nickname || "Fondator FloLite", MAX_NICK_LEN) || "Fondator FloLite";
      const msgId = randomId("msg");
      await env.DB.prepare("UPDATE chat_messages SET is_pinned = 0 WHERE is_pinned = 1").run();
      await env.DB
        .prepare(
          `INSERT INTO chat_messages (id, account_id, account_code, author_name, plan_badge, is_admin, is_pinned, message, ip_hash, created_at)
           VALUES (?, NULL, 'ADMIN', ?, 'Admin', 1, 1, ?, NULL, ?)`
        )
        .bind(msgId, authorName, cleanText, now)
        .run();
      const row = await env.DB.prepare("SELECT * FROM chat_messages WHERE id = ?").bind(msgId).first();
      return jsonResponse({ ok: true, message: formatPublicMessage(row) });
    }

    if (action !== "send") {
      return jsonResponse({ error: "Acțiune invalidă." }, 400);
    }

    const rawMsg = String(body.message || "").trim();
    if (rawMsg.length > MAX_MSG_LEN) {
      return jsonResponse({ error: `Mesajul poate avea maxim ${MAX_MSG_LEN} de caractere.` }, 400);
    }
    const cleanMsg = sanitizePlainText(rawMsg, MAX_MSG_LEN);
    if (!cleanMsg) {
      return jsonResponse({ error: "Mesajul nu poate fi gol." }, 400);
    }

    const ip = getClientIp(request);
    if (!isAdmin) {
      const rl = await enforceRateLimit(env.DB, `chat_msg:${ip}`, 1, RATE_WINDOW_MS, true);
      if (!rl.allowed) {
        return rateLimitResponse(rl.retryAfterSec, "Așteaptă 3 secunde între mesaje.");
      }
    }

    let accountId = null;
    let accountCode = null;
    let authorName = "";
    let planBadge = "Trial";
    let isAdminFlag = 0;

    if (isAdmin) {
      authorName = sanitizePlainText(body.nickname || "Fondator FloLite", MAX_NICK_LEN) || "Fondator FloLite";
      planBadge = "Admin";
      accountCode = "ADMIN";
      isAdminFlag = 1;
    } else {
      const token = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
      const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
      let acc = null;
      if (token) {
        const verified = await verifySessionToken(secret, token);
        if (verified) {
          acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(verified.accountId).first();
        }
      }

      if (acc) {
        if (acc.status === "banned" || acc.status === "suspended") {
          return jsonResponse({ error: "Contul tău este blocat și nu poate trimite mesaje." }, 403);
        }
        const nick = sanitizePlainText(body.nickname || "", MAX_NICK_LEN);
        if (/^(admin|fondator|flolite\s*admin|moderator)/i.test(nick)) {
          return jsonResponse({ error: "Acest nume este rezervat administratorului." }, 400);
        }
        accountId = acc.id;
        accountCode = acc.account_code;
        authorName = resolveAuthenticatedAuthor(acc, nick);
        planBadge = resolvePlanBadge(acc);
      } else {
        const nick = sanitizePlainText(body.nickname || "", MAX_NICK_LEN);
        if (nick.length < 2) {
          return jsonResponse({ error: "Alege un nickname scurt (minim 2 caractere) sau autentifică-te în contul #FLO." }, 400);
        }
        if (/^(admin|fondator|flolite\s*admin|moderator)/i.test(nick)) {
          return jsonResponse({ error: "Acest nickname este rezervat administratorului." }, 400);
        }
        authorName = nick;
        planBadge = "Trial";
      }
    }

    const msgId = randomId("msg");
    const ipHash = await hashIpShort(ip);
    await env.DB
      .prepare(
        `INSERT INTO chat_messages (id, account_id, account_code, author_name, plan_badge, is_admin, is_pinned, message, ip_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .bind(msgId, accountId, accountCode, authorName, planBadge, isAdminFlag, cleanMsg, ipHash, now)
      .run();

    // Keep only the latest 100 non-pinned messages to protect D1 storage
    await env.DB
      .prepare(
        `DELETE FROM chat_messages
         WHERE is_pinned = 0
           AND id NOT IN (
             SELECT id FROM chat_messages WHERE is_pinned = 0 ORDER BY created_at DESC LIMIT ?
           )`
      )
      .bind(CHAT_HISTORY_LIMIT)
      .run();

    const inserted = await env.DB
      .prepare("SELECT id, account_code, author_name, plan_badge, is_admin, is_pinned, message, created_at FROM chat_messages WHERE id = ?")
      .bind(msgId)
      .first();

    return jsonResponse({
      ok: true,
      message: formatPublicMessage(inserted),
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare la trimiterea mesajului." }, 400);
  }
}
