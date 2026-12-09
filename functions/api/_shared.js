// Shared utilities for Flo Lite TV 5.0 Commercial Accounts, Cloud Sync & Cloudflare D1

export const TRIAL_HOURS = 48;
export const TRIAL_MS = 48 * 3600 * 1000;
export const PLAN_DAYS = 30;
export const DAY_MS = 86400000;

export const PLANS = {
  solo: {
    key: "solo",
    name: "Solo",
    maxDevices: 1,
    priceEur: "3.80",
    priceRon: 19,
    days: 30,
    durations: {
      "1m": { key: "1m", label: "1 Lună", days: 30, priceRon: 19, priceEur: "3.80", perMonthRon: 19, note: "" },
      "3m": { key: "3m", label: "3 Luni", days: 90, priceRon: 49, priceEur: "9.80", perMonthRon: 16, note: "~16 lei/lună" },
      "12m": { key: "12m", label: "12 Luni", days: 365, priceRon: 169, priceEur: "33.80", perMonthRon: 14, note: "~14 lei/lună" },
    },
  },
  family: {
    key: "family",
    name: "Family",
    maxDevices: 5,
    priceEur: "5.80",
    priceRon: 29,
    days: 30,
    durations: {
      "1m": { key: "1m", label: "1 Lună", days: 30, priceRon: 29, priceEur: "5.80", perMonthRon: 29, note: "" },
      "3m": { key: "3m", label: "3 Luni", days: 90, priceRon: 75, priceEur: "15.00", perMonthRon: 25, note: "25 lei/lună" },
      "6m": { key: "6m", label: "6 Luni", days: 180, priceRon: 139, priceEur: "27.80", perMonthRon: 23, note: "~23 lei/lună • 1 lună gratis" },
      "12m": { key: "12m", label: "12 Luni", days: 365, priceRon: 249, priceEur: "49.80", perMonthRon: 21, note: "~21 lei/lună • peste 3 luni gratis" },
    },
  },
  founding: {
    key: "founding",
    name: "Family FONDATOR",
    maxDevices: 5,
    priceEur: "3.80",
    priceRon: 19,
    days: 30,
    durations: {
      "1m": { key: "1m", label: "1 Lună", days: 30, priceRon: 19, priceEur: "3.80", perMonthRon: 19, note: "19 lei/lună blocat" },
      "3m": { key: "3m", label: "3 Luni", days: 90, priceRon: 57, priceEur: "11.40", perMonthRon: 19, note: "19 lei/lună blocat" },
      "6m": { key: "6m", label: "6 Luni", days: 180, priceRon: 114, priceEur: "22.80", perMonthRon: 19, note: "19 lei/lună blocat" },
      "12m": { key: "12m", label: "12 Luni", days: 365, priceRon: 228, priceEur: "45.60", perMonthRon: 19, note: "19 lei/lună blocat" },
    },
  },
};

export const PROMO_CODES = {
  FONDATOR: {
    code: "FONDATOR",
    planKey: "founding",
    priceEur: "3.80",
    priceRon: 19,
    maxDevices: 5,
    label: "Family FONDATOR (19 lei / lună • 5 dispozitive • preț blocat)",
  },
};

export const DEFAULT_PRICE_EUR = PLANS.family.priceEur;
export const PLAN_PRICE_RON = PLANS.family.priceRon;

export function resolveEffectiveMaxDevices(account) {
  if (!account) return 5;
  const plan = String(account.plan || "trial").trim().toLowerCase();
  if (plan === "solo") return Math.max(1, Number(account.max_devices || 1));
  if (plan === "trial" || plan === "family" || plan === "founding") {
    return Math.max(5, Number(account.max_devices || 5));
  }
  return Math.max(1, Number(account.max_devices || 5));
}

export function resolvePlanPricing(planKey, promoCodeRaw = "", durationKeyRaw = "1m") {
  const promo = String(promoCodeRaw || "").trim().toUpperCase();
  const durKeyIn = String(durationKeyRaw || "1m").trim().toLowerCase();
  if (promo && PROMO_CODES[promo]) {
    const pr = PROMO_CODES[promo];
    const base = PLANS.founding;
    const dur = (base.durations && base.durations[durKeyIn]) || base.durations["1m"];
    return {
      ...base,
      durationKey: dur.key,
      durationLabel: dur.label,
      durationNote: dur.note,
      days: dur.days,
      priceRon: dur.priceRon,
      priceEur: dur.priceEur,
      perMonthRon: dur.perMonthRon,
      promoCode: promo,
      promoValid: true,
      promoLabel: pr.label,
    };
  }
  const cleanPlan = String(planKey || "").trim().toLowerCase();
  const base = PLANS[cleanPlan] || PLANS.family;
  const dur = (base.durations && base.durations[durKeyIn]) || base.durations["1m"];
  return {
    ...base,
    durationKey: dur.key,
    durationLabel: dur.label,
    durationNote: dur.note,
    days: dur.days,
    priceRon: dur.priceRon,
    priceEur: dur.priceEur,
    perMonthRon: dur.perMonthRon,
    promoCode: promo || "",
    promoValid: false,
    promoLabel: "",
  };
}

export function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "https://flotvlite.pages.dev",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Key, X-Device-Id, X-Device-Model, X-Client-Platform, X-App-Version, X-Current-Stream, X-Device-Fingerprint, X-Device-Fp, X-Device-Mac",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    ...extra,
  };
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8", ...extraHeaders }),
  });
}

export function handleOptions() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

export function randomId(prefix = "") {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return prefix ? `${prefix}_${hex}` : hex;
}

export function generateShortCode(prefix = "FL-") {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let out = prefix;
  for (let i = 0; i < 4; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateTvLinkCode() {
  const digits = new Uint8Array(3);
  crypto.getRandomValues(digits);
  const num = Array.from(digits, (b) => String(b % 10)).join("");
  return `FLO${num}`;
}

export function formatTvLinkCode(raw) {
  const clean = String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.startsWith("FLO") && clean.length === 6) {
    return `FLO-${clean.slice(3)}`;
  }
  return clean;
}

export function generateVoucherCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let p1 = "", p2 = "";
  for (let i = 0; i < 4; i++) p1 += alphabet[bytes[i] % alphabet.length];
  for (let i = 4; i < 8; i++) p2 += alphabet[bytes[i] % alphabet.length];
  return `FLO5-${p1}-${p2}`;
}

export function constantTimeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isAdminAuthorized(request, env) {
  const secret = env.ADMIN_SECRET;
  if (!secret || secret.length < 8) return false;
  const auth = request.headers.get("Authorization") || "";
  const headerKey = request.headers.get("X-Admin-Key") || "";
  const candidate = auth.startsWith("Bearer ") ? auth.slice(7).trim() : headerKey.trim();
  return constantTimeEqual(candidate, secret);
}

export function normalizeIdentifier(raw) {
  return String(raw || "").trim().toLowerCase().slice(0, 80);
}

export function isValidIdentifier(ident) {
  return /^[a-z0-9._+-@]{3,80}$/.test(ident);
}

export function isValidEmail(raw) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeIdentifier(raw));
}

export function isValidPin(pin) {
  return /^\d{4,6}$/.test(String(pin || "").trim());
}

export function isValidPassword(password) {
  const s = String(password || "");
  return s.length >= 6 && s.length <= 128;
}

export async function hashPassword(password) {
  const raw = String(password || "");
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const saltHex = Array.from(saltBytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const iterations = 100000;
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(raw),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  const hashHex = Array.from(new Uint8Array(derived), (b) => b.toString(16).padStart(2, "0")).join("");
  return `pbkdf2:${iterations}:${saltHex}:${hashHex}`;
}

export async function hashPin(pin) {
  const saltBytes = new Uint8Array(12);
  crypto.getRandomValues(saltBytes);
  const saltHex = Array.from(saltBytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const data = new TextEncoder().encode(`${saltHex}:${String(pin).trim()}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hashHex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${saltHex}:${hashHex}`;
}

export async function verifyPin(pin, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  if (storedHash.startsWith("pbkdf2:")) {
    const parts = storedHash.split(":");
    if (parts.length !== 4) return false;
    const iterations = Math.min(300000, Math.max(1000, Number(parts[1] || 100000)));
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (!saltHex || !expectedHex || saltHex.length % 2 !== 0) return false;
    const saltBytes = new Uint8Array(saltHex.length / 2);
    for (let i = 0; i < saltHex.length; i += 2) {
      saltBytes[i / 2] = parseInt(saltHex.slice(i, i + 2), 16);
    }
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(String(pin || "")),
      { name: "PBKDF2" },
      false,
      ["deriveBits"]
    );
    const derived = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
      keyMaterial,
      256
    );
    const actualHex = Array.from(new Uint8Array(derived), (b) => b.toString(16).padStart(2, "0")).join("");
    return constantTimeEqual(actualHex, expectedHex);
  }
  const [saltHex, expectedHex] = storedHash.split(":");
  if (!saltHex || !expectedHex) return false;
  const data = new TextEncoder().encode(`${saltHex}:${String(pin || "").trim()}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const actualHex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return constantTimeEqual(actualHex, expectedHex);
}

export async function verifyAccountSecret(secretInput, account) {
  if (!account) return false;
  const candidate = String(secretInput || "");
  if (account.password_hash && await verifyPin(candidate, account.password_hash)) return true;
  if (account.pin_hash && await verifyPin(candidate.trim(), account.pin_hash)) return true;
  return false;
}

export async function nextAccountCode(db) {
  const cntRow = await db.prepare("SELECT COUNT(*) as c FROM accounts").first();
  let num = 1001 + Number((cntRow && cntRow.c) || 0);
  for (let i = 0; i < 20; i++) {
    const candidate = `FLO${num + i}`;
    const exists = await db.prepare("SELECT id FROM accounts WHERE account_code = ?").bind(candidate).first();
    if (!exists) return candidate;
  }
  const rnd = 1000 + Math.floor(Math.random() * 89999);
  return `FLO${rnd}`;
}

export function normalizeLookupCode(raw) {
  return String(raw || "").trim().toUpperCase().replace(/^#/, "");
}

export async function findAccountByAnyCode(db, codeOrDevice) {
  const raw = String(codeOrDevice || "").trim();
  if (!raw) return null;
  const upper = normalizeLookupCode(raw);

  // 1. Account ID directly
  if (raw.startsWith("acc_")) {
    const byId = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(raw).first();
    if (byId) return byId;
  }
  // 2. Account Code (#FLO1024 -> FLO1024)
  let acc = await db.prepare("SELECT * FROM accounts WHERE account_code = ?").bind(upper).first();
  if (acc) return acc;

  // 3. Legacy pairing code (FL-XXXX)
  acc = await db.prepare("SELECT * FROM accounts WHERE legacy_pairing_code = ?").bind(upper).first();
  if (acc) return acc;

  // 4. Registered device_id in account_devices
  const dev = await db.prepare("SELECT account_id FROM account_devices WHERE device_id = ?").bind(raw).first();
  if (dev && dev.account_id) {
    return await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(dev.account_id).first();
  }
  return null;
}

export function computeAccountStatus(acc, now = Date.now()) {
  if (!acc) {
    return { playable: false, effectiveStatus: "expired", msLeft: 0, hoursLeft: 0, minsLeft: 0, daysLeft: 0, trialStarted: false, trialPending: false, trialAlreadyClaimed: false };
  }
  const alreadyClaimed = Boolean(Number(acc.trial_already_claimed || 0));
  if (acc.status === "banned" || acc.status === "suspended") {
    return { playable: false, effectiveStatus: "banned", msLeft: 0, hoursLeft: 0, minsLeft: 0, daysLeft: 0, trialStarted: Boolean(acc.trial_started_at), trialPending: false, trialAlreadyClaimed: alreadyClaimed };
  }
  if (acc.status === "trial_pending" && !acc.trial_started_at) {
    return {
      playable: false,
      effectiveStatus: "trial_pending",
      msLeft: 0,
      hoursLeft: 0,
      minsLeft: 0,
      daysLeft: 0,
      trialStarted: false,
      trialPending: true,
      trialAlreadyClaimed: alreadyClaimed,
    };
  }
  const exp = Number(acc.expires_at || 0);
  const diff = exp - now;
  if (diff <= 0) {
    return { playable: false, effectiveStatus: "expired", msLeft: 0, hoursLeft: 0, minsLeft: 0, daysLeft: 0, trialStarted: Boolean(acc.trial_started_at), trialPending: false, trialAlreadyClaimed: alreadyClaimed };
  }
  const hoursLeft = Math.floor(diff / 3600000);
  const minsLeft = Math.floor((diff % 3600000) / 60000);
  const daysLeft = Math.ceil(diff / DAY_MS);
  const effectiveStatus = acc.status === "active" ? "active" : "trial";
  return { playable: true, effectiveStatus, msLeft: diff, hoursLeft, minsLeft, daysLeft, trialStarted: true, trialPending: false, trialAlreadyClaimed: alreadyClaimed };
}

export async function startTrialIfPending(db, account, now = Date.now()) {
  if (!account || account.status !== "trial_pending" || account.trial_started_at) {
    return account;
  }
  const expiresAt = now + TRIAL_MS;
  await db
    .prepare(
      "UPDATE accounts SET status = 'trial', trial_started_at = ?, expires_at = ?, updated_at = ? WHERE id = ? AND status = 'trial_pending' AND trial_started_at IS NULL"
    )
    .bind(now, expiresAt, now, account.id)
    .run();
  return await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(account.id).first();
}

let _lockTablesReady = false;
let _authSchemaReady = false;

export async function ensureAuthAndTrialSchema(db) {
  if (_authSchemaReady || !db) return;
  try {
    await db.prepare(
      "CREATE TABLE IF NOT EXISTS trial_devices (device_fingerprint TEXT PRIMARY KEY, first_flo_id TEXT NOT NULL, first_ip TEXT, claimed_at INTEGER NOT NULL)"
    ).run();
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_trial_devices_ip ON trial_devices(first_ip, claimed_at)").run();

    const alters = [
      "ALTER TABLE accounts ADD COLUMN email TEXT",
      "ALTER TABLE accounts ADD COLUMN password_hash TEXT",
      "ALTER TABLE accounts ADD COLUMN trial_already_claimed INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE accounts ADD COLUMN device_fingerprint TEXT",
      "ALTER TABLE account_devices ADD COLUMN device_fingerprint TEXT",
    ];
    for (const stmt of alters) {
      try {
        await db.prepare(stmt).run();
      } catch {
        // Column already exists — safe non-destructive migration
      }
    }
    try {
      await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_email_uq ON accounts(email) WHERE email IS NOT NULL").run();
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_accdev_fp ON account_devices(device_fingerprint)").run();
    } catch {
      // Ignore if index already exists
    }
    _authSchemaReady = true;
  } catch {
    // Best effort
  }
}

export async function ensureLockTables(db) {
  if (!db) return;
  await ensureAuthAndTrialSchema(db);
  if (_lockTablesReady) return;
  try {
    await db.prepare(
      "CREATE TABLE IF NOT EXISTS device_hardware_locks (hardware_fp TEXT PRIMARY KEY, account_id TEXT NOT NULL, device_id TEXT NOT NULL, mac_address TEXT, last_ip_hash TEXT, client_type TEXT NOT NULL DEFAULT 'web', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"
    ).run();
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_hwlock_mac ON device_hardware_locks(mac_address)").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_hwlock_account ON device_hardware_locks(account_id)").run();
    await db.prepare(
      "CREATE TABLE IF NOT EXISTS ip_trial_locks (ip_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, client_type TEXT NOT NULL DEFAULT 'web', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"
    ).run();
    _lockTablesReady = true;
  } catch (e) {
    // Best-effort; ignore if concurrent DDL
  }
}

export function normalizeMacAddress(raw) {
  const s = String(raw || "").trim().toUpperCase().replace(/[^0-9A-F]/g, "");
  if (s.length !== 12) return "";
  if (s === "020000000000" || s === "000000000000" || s === "FFFFFFFFFFFF") return "";
  return s.match(/.{2}/g).join(":");
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text || "")));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function readCookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  if (!raw) return "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return "";
}

export function buildHwCookieHeader(hwFp) {
  if (!hwFp) return {};
  return {
    "Set-Cookie": `flolite_hw=${encodeURIComponent(hwFp)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax; Secure`,
  };
}

export function extractDeviceFingerprint(request, body = {}) {
  const candidates = [
    body.device_fingerprint,
    request.headers.get("X-Device-Fingerprint"),
    body.hardware_fp,
    request.headers.get("X-Device-Fp"),
  ];
  for (const raw of candidates) {
    const clean = String(raw || "").trim().slice(0, 128);
    if (clean.length >= 10) return clean;
  }
  return "";
}

export function isAndroidClientRequest(request, body = {}) {
  const ctype = String(body.client_type || request.headers.get("X-Client-Platform") || "").trim().toLowerCase();
  const deviceId = String(body.device_id || request.headers.get("X-Device-Id") || "").trim();
  const hasExplicitAndroidFp = Boolean(
    String(body.device_fingerprint || request.headers.get("X-Device-Fingerprint") || "").trim().length >= 10
  );
  if (ctype === "tv" || ctype === "mobile" || ctype === "android") return true;
  if (hasExplicitAndroidFp && ctype !== "web") return true;
  if (deviceId.startsWith("TV-") || deviceId.startsWith("MOB-")) return true;
  return false;
}

export async function claimAndroidTrialIfEligible(db, account, { deviceFingerprint = "", rawIp = "", ipHash = "", now = Date.now() } = {}) {
  if (!db || !account) return { account, trialGranted: false, trialAlreadyClaimed: false };
  await ensureAuthAndTrialSchema(db);

  if (account.plan !== "trial" || account.status !== "trial_pending" || account.trial_started_at) {
    return {
      account,
      trialGranted: account.status === "trial" && Number(account.expires_at || 0) > now,
      trialAlreadyClaimed: Boolean(Number(account.trial_already_claimed || 0)),
    };
  }

  const fp = String(deviceFingerprint || "").trim().slice(0, 128);
  const ipKey = ipHash || (rawIp ? (await sha256Hex("flolite-ip:" + rawIp)).slice(0, 32) : "");
  if (!fp || fp.length < 10) {
    return { account, trialGranted: false, trialAlreadyClaimed: false };
  }

  const existingFp = await db
    .prepare("SELECT first_flo_id, claimed_at FROM trial_devices WHERE device_fingerprint = ?")
    .bind(fp)
    .first();

  let ipLimitHit = false;
  if (!existingFp && ipKey) {
    const ipRecent = await db
      .prepare("SELECT COUNT(*) as c FROM trial_devices WHERE first_ip = ? AND claimed_at >= ?")
      .bind(ipKey, now - DAY_MS)
      .first();
    if (Number((ipRecent && ipRecent.c) || 0) >= 2) {
      ipLimitHit = true;
    }
  }

  if (existingFp || ipLimitHit) {
    await db
      .prepare(
        "UPDATE accounts SET plan = 'expired', status = 'expired', expires_at = ?, trial_already_claimed = 1, device_fingerprint = ?, updated_at = ? WHERE id = ? AND status = 'trial_pending'"
      )
      .bind(now, fp, now, account.id)
      .run();
    const updated = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(account.id).first();
    return { account: updated || account, trialGranted: false, trialAlreadyClaimed: true, ipLimitHit };
  }

  await db
    .prepare("INSERT OR IGNORE INTO trial_devices (device_fingerprint, first_flo_id, first_ip, claimed_at) VALUES (?, ?, ?, ?)")
    .bind(fp, account.account_code, ipKey || "", now)
    .run();

  const expiresAt = now + TRIAL_MS;
  await db
    .prepare(
      "UPDATE accounts SET plan = 'trial', status = 'trial', trial_started_at = ?, expires_at = ?, trial_already_claimed = 0, device_fingerprint = ?, updated_at = ? WHERE id = ? AND status = 'trial_pending'"
    )
    .bind(now, expiresAt, fp, now, account.id)
    .run();

  const updated = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(account.id).first();
  return { account: updated || account, trialGranted: true, trialAlreadyClaimed: false };
}

export async function extractHardwareInfo(request, body = {}) {
  const macAddress = normalizeMacAddress(body.hardware_mac || body.mac_address || request.headers.get("X-Device-Mac") || "");
  const explicitFp = String(body.device_fingerprint || request.headers.get("X-Device-Fingerprint") || "").trim().slice(0, 128);
  const bodyFp = explicitFp || String(body.hardware_fp || request.headers.get("X-Device-Fp") || "").trim().slice(0, 128);
  const cookieFp = readCookieValue(request, "flolite_hw").trim().slice(0, 128);
  const rawIp = (request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "").split(",")[0].trim();
  const ipHash = rawIp ? (await sha256Hex("flolite-ip:" + rawIp)).slice(0, 32) : "";

  let hardwareFp = "";
  if (explicitFp && explicitFp.length >= 10) {
    hardwareFp = explicitFp;
  } else if (macAddress) {
    hardwareFp = "MAC-" + macAddress.replace(/:/g, "");
  } else if (bodyFp && bodyFp.length >= 10) {
    hardwareFp = bodyFp;
  } else if (cookieFp && cookieFp.length >= 10) {
    hardwareFp = cookieFp;
  }

  return { macAddress, hardwareFp, deviceFingerprint: explicitFp || bodyFp, ipHash, rawIp };
}

export async function findLockedAccountForHardware(db, hwInfo = {}) {
  if (!db) return null;
  await ensureLockTables(db);
  const { hardwareFp, macAddress, ipHash } = hwInfo;
  let lock = null;
  if (hardwareFp) {
    lock = await db.prepare("SELECT * FROM device_hardware_locks WHERE hardware_fp = ?").bind(hardwareFp).first();
  }
  if (!lock && macAddress) {
    lock = await db.prepare("SELECT * FROM device_hardware_locks WHERE mac_address = ?").bind(macAddress).first();
  }
  if (lock && lock.account_id) {
    const acc = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(lock.account_id).first();
    if (acc) return { account: acc, lock };
  }
  if (!hardwareFp && ipHash) {
    const ipLock = await db.prepare("SELECT * FROM ip_trial_locks WHERE ip_hash = ?").bind(ipHash).first();
    if (ipLock && ipLock.account_id) {
      const acc = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(ipLock.account_id).first();
      if (acc) return { account: acc, lock: null };
    }
  }
  return null;
}

export async function upsertHardwareLock(db, accountId, deviceId, clientType, hwInfo = {}) {
  if (!db || !accountId) return;
  await ensureLockTables(db);
  const now = Date.now();
  const fp = hwInfo.hardwareFp || "";
  const mac = hwInfo.macAddress || null;
  const ipHash = hwInfo.ipHash || null;
  if (fp) {
    await db
      .prepare(
        "INSERT INTO device_hardware_locks (hardware_fp, account_id, device_id, mac_address, last_ip_hash, client_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(hardware_fp) DO UPDATE SET device_id = excluded.device_id, mac_address = COALESCE(excluded.mac_address, device_hardware_locks.mac_address), last_ip_hash = COALESCE(excluded.last_ip_hash, device_hardware_locks.last_ip_hash), updated_at = excluded.updated_at"
      )
      .bind(fp, accountId, deviceId, mac, ipHash, clientType || "web", now, now)
      .run();
  }
  if (ipHash && clientType === "web") {
    await db
      .prepare(
        "INSERT INTO ip_trial_locks (ip_hash, account_id, client_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(ip_hash) DO UPDATE SET updated_at = excluded.updated_at"
      )
      .bind(ipHash, accountId, clientType, now, now)
      .run();
  }
}

export async function createOrGetDeviceAccount(db, deviceId, deviceLabel = "Android TV", clientType = "tv", hwInfo = {}) {
  const cleanId = String(deviceId || "").trim().slice(0, 128);
  if (cleanId.length < 8) {
    throw new Error("device_id invalid");
  }
  await ensureLockTables(db);
  const now = Date.now();
  const label = String(deviceLabel || "Dispozitiv").trim().slice(0, 80);
  const ctype = ["web", "tv", "mobile"].includes(clientType) ? clientType : cleanId.startsWith("WEB-") ? "web" : cleanId.startsWith("MOB-") ? "mobile" : "tv";

  const existingDev = await db.prepare("SELECT * FROM account_devices WHERE device_id = ?").bind(cleanId).first();
  if (existingDev) {
    const acc = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(existingDev.account_id).first();
    if (acc) {
      await db.prepare("UPDATE account_devices SET last_seen_at = ? WHERE id = ?").bind(now, existingDev.id).run();
      await db.prepare("UPDATE accounts SET last_seen_at = ? WHERE id = ?").bind(now, acc.id).run();
      await upsertHardwareLock(db, acc.id, cleanId, ctype, hwInfo);
      return { account: acc, device: existingDev, isNew: false };
    }
  }

  // Check if this physical device (MAC / deterministic hardware fingerprint) already used a trial/account!
  const locked = await findLockedAccountForHardware(db, hwInfo);
  if (locked && locked.account) {
    const acc = locked.account;
    const oldDevId = locked.lock && locked.lock.device_id ? locked.lock.device_id : "";
    if (oldDevId && oldDevId !== cleanId) {
      // Replace the old guest/device slot from the same physical hardware so it does not consume an extra slot
      await db.prepare("DELETE FROM account_devices WHERE account_id = ? AND device_id = ?").bind(acc.id, oldDevId).run();
    }
    const slot = await ensureDeviceSlotForAccount(db, acc, cleanId, label, ctype);
    await upsertHardwareLock(db, acc.id, cleanId, ctype, hwInfo);
    const dev = slot && slot.device ? slot.device : await db.prepare("SELECT * FROM account_devices WHERE device_id = ?").bind(cleanId).first();
    return { account: acc, device: dev, isNew: false };
  }

  // Create a fresh guest/auto-provisioned 48h trial_pending account (trial clock starts only on first Play!)
  const accId = randomId("acc");
  const devRowId = randomId("dev");
  const accCode = await nextAccountCode(db);
  const jti = randomId("jti");
  let pairCode = generateShortCode("FL-");
  for (let i = 0; i < 5; i++) {
    const dup = await db.prepare("SELECT id FROM accounts WHERE legacy_pairing_code = ?").bind(pairCode).first();
    if (!dup) break;
    pairCode = generateShortCode("FL-");
  }

  await db
    .prepare(
      "INSERT INTO accounts (id, account_code, identifier, pin_hash, plan, max_devices, status, trial_started_at, expires_at, legacy_pairing_code, last_seen_at, created_at, updated_at) VALUES (?, ?, NULL, NULL, 'trial', 5, 'trial_pending', NULL, NULL, ?, ?, ?, ?)"
    )
    .bind(accId, accCode, pairCode, now, now, now)
    .run();

  await db
    .prepare(
      "INSERT INTO account_devices (id, account_id, device_id, device_label, client_type, session_jti, last_seen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .bind(devRowId, accId, cleanId, label, ctype, jti, now, now)
    .run();

  await db
    .prepare("INSERT OR IGNORE INTO cloud_sync (account_id, favorites_json, vod_progress_json, updated_at) VALUES (?, '[]', '[]', ?)")
    .bind(accId, now)
    .run();

  await upsertHardwareLock(db, accId, cleanId, ctype, hwInfo);

  const acc = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(accId).first();
  const dev = await db.prepare("SELECT * FROM account_devices WHERE id = ?").bind(devRowId).first();
  return { account: acc, device: dev, isNew: true };
}

export function isWebBrowserDevice(clientType, deviceId) {
  const c = String(clientType || "").trim().toLowerCase();
  const d = String(deviceId || "").trim();
  return c === "web" || d.startsWith("WEB-");
}

export async function ensureDeviceSlotForAccount(db, account, deviceId, deviceLabel = "Dispozitiv", clientType = "web", deviceFingerprint = "") {
  await ensureAuthAndTrialSchema(db);
  const cleanId = String(deviceId || "").trim().slice(0, 128);
  if (cleanId.length < 8) {
    throw new Error("device_id invalid");
  }
  const cleanFp = String(deviceFingerprint || "").trim().slice(0, 128);
  const now = Date.now();
  const label = String(deviceLabel || "Dispozitiv").trim().slice(0, 80);
  const ctype = ["web", "tv", "mobile"].includes(clientType) ? clientType : cleanId.startsWith("WEB-") ? "web" : cleanId.startsWith("MOB-") ? "mobile" : "tv";
  const isWeb = isWebBrowserDevice(ctype, cleanId);

  // Clean up any legacy browser rows so web logins never count toward device slots
  await db
    .prepare("DELETE FROM account_devices WHERE account_id = ? AND (client_type = 'web' OR device_id LIKE 'WEB-%')")
    .bind(account.id)
    .run();

  const currentForAccount = await db
    .prepare("SELECT * FROM account_devices WHERE account_id = ? AND client_type != 'web' AND device_id NOT LIKE 'WEB-%' ORDER BY last_seen_at DESC")
    .bind(account.id)
    .all();
  const list = currentForAccount.results || [];

  if (isWeb) {
    await db.prepare("UPDATE accounts SET last_seen_at = ?, updated_at = ? WHERE id = ?").bind(now, now, account.id).run();
    return {
      ok: true,
      isWeb: true,
      device: { device_id: "", session_jti: "web", client_type: "web" },
      devicesCount: list.length,
    };
  }

  let existing = list.find((d) => d.device_id === cleanId);
  if (!existing && cleanFp.length >= 10) {
    existing = list.find((d) => d.device_fingerprint && d.device_fingerprint === cleanFp);
  }
  if (existing) {
    if (existing.device_id !== cleanId) {
      await db.prepare("DELETE FROM account_devices WHERE device_id = ? AND id != ?").bind(cleanId, existing.id).run();
    }
    const nextFp = cleanFp || existing.device_fingerprint || "";
    await db
      .prepare("UPDATE account_devices SET device_id = ?, device_label = ?, client_type = ?, device_fingerprint = ?, last_seen_at = ? WHERE id = ?")
      .bind(cleanId, label, ctype, nextFp || null, now, existing.id)
      .run();
    const updatedDev = await db.prepare("SELECT * FROM account_devices WHERE id = ?").bind(existing.id).first();
    return { ok: true, device: updatedDev || existing, devicesCount: list.length };
  }

  const maxDev = resolveEffectiveMaxDevices(account);
  if (list.length >= maxDev) {
    return {
      ok: false,
      errorCode: "DEVICE_LIMIT_REACHED",
      maxDevices: maxDev,
      devices: list.map((d) => ({
        device_id: d.device_id,
        device_label: d.device_label,
        client_type: d.client_type,
        last_seen_at: Number(d.last_seen_at),
      })),
    };
  }

  // If device_id was bound to an old guest/other account, move it to this account cleanly
  await db.prepare("DELETE FROM account_devices WHERE device_id = ?").bind(cleanId).run();

  const devRowId = randomId("dev");
  const jti = randomId("jti");
  await db
    .prepare(
      "INSERT INTO account_devices (id, account_id, device_id, device_label, client_type, device_fingerprint, session_jti, last_seen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .bind(devRowId, account.id, cleanId, label, ctype, cleanFp || null, jti, now, now)
    .run();
  await db.prepare("UPDATE accounts SET last_seen_at = ?, updated_at = ? WHERE id = ?").bind(now, now, account.id).run();
  const dev = await db.prepare("SELECT * FROM account_devices WHERE id = ?").bind(devRowId).first();
  return { ok: true, device: dev, devicesCount: list.length + 1 };
}

export async function extendAccountPlan(db, accountId, { planKey = "family", days = PLAN_DAYS, promoCode = "", now = Date.now() } = {}) {
  const acc = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(accountId).first();
  if (!acc) throw new Error("Cont negăsit");
  const pricing = resolvePlanPricing(planKey, promoCode);
  const base = acc.status === "active" ? Math.max(now, Number(acc.expires_at || 0)) : Math.max(now, Number(acc.expires_at || 0));
  const newExpires = (acc.status === "trial_pending" ? now : base) + Number(days || pricing.days) * DAY_MS;

  await db
    .prepare(
      "UPDATE accounts SET plan = ?, max_devices = ?, status = 'active', expires_at = ?, promo_code = COALESCE(NULLIF(?, ''), promo_code), updated_at = ? WHERE id = ?"
    )
    .bind(pricing.key, pricing.maxDevices, newExpires, pricing.promoValid ? pricing.promoCode : "", now, accountId)
    .run();

  return await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(accountId).first();
}

export async function creditAccountFromPayment(
  db,
  { accountId, provider, externalTxId, planKey = "family", promoCode = "", amountRon, currency, amountCharged, days = PLAN_DAYS, note = "" }
) {
  const now = Date.now();
  if (externalTxId) {
    const existing = await db.prepare("SELECT id, status FROM payments WHERE external_tx_id = ?").bind(externalTxId).first();
    if (existing && existing.status === "completed") {
      const acc = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(accountId).first();
      return { alreadyCredited: true, account: acc };
    }
  }
  const pricing = resolvePlanPricing(planKey, promoCode);
  const payId = randomId("pay");
  await db
    .prepare(
      "INSERT INTO payments (id, account_id, license_id, provider, external_tx_id, plan, promo_code, amount_ron, currency, amount_charged, status, pending_verification, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', 0, ?, ?)"
    )
    .bind(
      payId,
      accountId,
      accountId,
      provider,
      externalTxId || payId,
      pricing.key,
      pricing.promoValid ? pricing.promoCode : null,
      Number(amountRon || pricing.priceRon),
      currency || "EUR",
      String(amountCharged || `${pricing.priceEur} EUR`),
      note,
      now
    )
    .run();

  const updated = await extendAccountPlan(db, accountId, {
    planKey: pricing.key,
    days,
    promoCode,
    now,
  });
  return { alreadyCredited: false, account: updated, paymentId: payId };
}

export async function sendTelegramNotification(env, htmlMessage) {
  const token = (env && env.TELEGRAM_BOT_TOKEN) || "";
  const chatId = (env && env.TELEGRAM_CHAT_ID) || "";
  if (!token || !chatId) {
    return { sent: false, reason: "missing_telegram_config" };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlMessage,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    return { sent: res.ok, status: res.status };
  } catch (e) {
    return { sent: false, reason: e.message || "fetch_failed" };
  }
}

export function getPayPalBaseUrl(env) {
  return String(env.PAYPAL_MODE || "live").toLowerCase() === "sandbox"
    ? "https://api-m.sandbox.paypal.com"
    : "https://api-m.paypal.com";
}

export async function getPayPalAccessToken(env) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) {
    throw new Error("PayPal credentials not configured");
  }
  const base = getPayPalBaseUrl(env);
  const auth = btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`);
  const res = await fetch(`${base}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) {
    const errTxt = await res.text();
    throw new Error(`PayPal OAuth failed (${res.status}): ${errTxt}`);
  }
  const data = await res.json();
  return data.access_token;
}

export async function verifyPayPalWebhook(env, request, eventObj) {
  if (!env.PAYPAL_WEBHOOK_ID) {
    return false;
  }
  const token = await getPayPalAccessToken(env);
  const base = getPayPalBaseUrl(env);
  const verifyPayload = {
    auth_algo: request.headers.get("PAYPAL-AUTH-ALGO") || "",
    cert_url: request.headers.get("PAYPAL-CERT-URL") || "",
    transmission_id: request.headers.get("PAYPAL-TRANSMISSION-ID") || "",
    transmission_sig: request.headers.get("PAYPAL-TRANSMISSION-SIG") || "",
    transmission_time: request.headers.get("PAYPAL-TRANSMISSION-TIME") || "",
    webhook_id: env.PAYPAL_WEBHOOK_ID,
    webhook_event: eventObj,
  };
  const res = await fetch(`${base}/v1/notifications/verify-webhook-signature`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(verifyPayload),
  });
  if (!res.ok) return false;
  const result = await res.json();
  return result.verification_status === "SUCCESS";
}

async function signRawHmac(secret, msg) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

export async function signAccountSessionToken(secret, { accountId, deviceId = "", sessionJti = "", expiresAt }) {
  if (!secret || !accountId) return "";
  const exp = Number(expiresAt || Date.now() + 7 * DAY_MS);
  const msg = `${accountId}.${deviceId}.${sessionJti}.${exp}`;
  const sig = await signRawHmac(secret, msg);
  return `${msg}.${sig}`;
}

// Keep backward-compatible helper name for callers
export async function signSessionToken(secret, accountId, expiresAt) {
  return signAccountSessionToken(secret, { accountId, deviceId: "", sessionJti: "", expiresAt });
}

export async function verifySessionToken(secret, token) {
  if (!secret || !token) return null;
  const parts = String(token).split(".");
  if (parts.length === 5) {
    const [accountId, deviceId, sessionJti, expStr, _sig] = parts;
    const expiresAt = Number(expStr);
    if (!accountId || !Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
    const expected = await signAccountSessionToken(secret, { accountId, deviceId, sessionJti, expiresAt: expStr });
    if (!constantTimeEqual(String(token), expected)) return null;
    return { accountId, licenseId: accountId, deviceId, sessionJti, expiresAt };
  }
  if (parts.length === 3) {
    const [licenseId, expStr, _sig] = parts;
    const expiresAt = Number(expStr);
    if (!licenseId || licenseId.length < 6 || !Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
    const msg = `${licenseId}.${expStr}`;
    const expected = `${msg}.${await signRawHmac(secret, msg)}`;
    if (!constantTimeEqual(String(token), expected)) return null;
    return { accountId: licenseId, licenseId, deviceId: "", sessionJti: "", expiresAt };
  }
  return null;
}

export async function verifyActiveSessionWithDb(env, token) {
  const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
  const verified = await verifySessionToken(secret, token);
  if (!verified) return null;
  if (!env.DB) return verified;

  const acc = await dbGetAccountSafe(env.DB, verified.accountId);
  if (!acc) return null;
  const st = computeAccountStatus(acc, Date.now());
  if (!st.playable) return null;

  if (verified.deviceId && verified.sessionJti) {
    const dev = await env.DB
      .prepare("SELECT session_jti FROM account_devices WHERE account_id = ? AND device_id = ?")
      .bind(acc.id, verified.deviceId)
      .first();
    if (!dev || dev.session_jti !== verified.sessionJti) {
      return null;
    }
  }
  return { ...verified, account: acc, statusInfo: st };
}

async function dbGetAccountSafe(db, id) {
  let acc = await db.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first();
  if (!acc) {
    // Fallback if token came from legacy license id before reboot
    const lic = await db.prepare("SELECT pairing_code FROM licenses WHERE id = ?").bind(id).first();
    if (lic && lic.pairing_code) {
      acc = await db.prepare("SELECT * FROM accounts WHERE legacy_pairing_code = ?").bind(lic.pairing_code).first();
    }
  }
  return acc;
}

export function extractBearerOrParamToken(request) {
  const auth = request.headers.get("Authorization") || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  const url = new URL(request.url);
  return (url.searchParams.get("st") || "").trim();
}

export function isSafeExternalMediaUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.includes(":")
    ) {
      return false;
    }
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        a >= 224
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function getClientIp(request) {
  const cfIp = request.headers.get("CF-Connecting-IP");
  if (cfIp) return cfIp.trim().slice(0, 64);
  const xff = request.headers.get("X-Forwarded-For");
  if (xff) return xff.split(",")[0].trim().slice(0, 64);
  return "unknown";
}

export function escapeTelegramHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const rateMem = new Map();
let _rateTableReady = false;

export async function enforceRateLimit(db, bucketKey, maxRequests, windowMs, useDb = true) {
  const now = Date.now();
  if (rateMem.size > 4000) {
    for (const [k, v] of rateMem) {
      if (now - v.windowStart >= v.windowMs) rateMem.delete(k);
    }
  }
  const mem = rateMem.get(bucketKey);
  if (mem && now - mem.windowStart < windowMs) {
    mem.count += 1;
    if (mem.count > maxRequests) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((mem.windowStart + windowMs - now) / 1000)) };
    }
  } else {
    rateMem.set(bucketKey, { count: 1, windowStart: now, windowMs });
  }

  if (!useDb || !db) return { allowed: true, retryAfterSec: 0 };

  try {
    if (!_rateTableReady) {
      await db.prepare(
        "CREATE TABLE IF NOT EXISTS rate_limits (bucket_key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL)"
      ).run();
      _rateTableReady = true;
    }
    const row = await db.prepare("SELECT count, window_start FROM rate_limits WHERE bucket_key = ?").bind(bucketKey).first();
    if (!row || now - Number(row.window_start || 0) >= windowMs) {
      await db
        .prepare("INSERT INTO rate_limits (bucket_key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(bucket_key) DO UPDATE SET count = 1, window_start = excluded.window_start")
        .bind(bucketKey, now)
        .run();
      return { allowed: true, retryAfterSec: 0 };
    }
    const nextCount = Number(row.count || 0) + 1;
    await db.prepare("UPDATE rate_limits SET count = ? WHERE bucket_key = ?").bind(nextCount, bucketKey).run();
    if (nextCount > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((Number(row.window_start) + windowMs - now) / 1000));
      return { allowed: false, retryAfterSec };
    }
  } catch {}
  return { allowed: true, retryAfterSec: 0 };
}

export function rateLimitResponse(retryAfterSec = 60, msg = "Prea multe încercări. Încearcă din nou mai târziu.") {
  return jsonResponse({ error: msg, retry_after: retryAfterSec }, 429, {
    "Retry-After": String(retryAfterSec),
  });
}

let _telemetryTableReady = false;

export async function ensureTelemetryTable(db) {
  if (_telemetryTableReady || !db) return;
  try {
    await db.prepare(
      "CREATE TABLE IF NOT EXISTS device_telemetry (device_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, device_model TEXT, platform TEXT, app_version TEXT, current_stream TEXT, last_ip TEXT, last_seen_at INTEGER NOT NULL)"
    ).run();
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_telemetry_last_seen ON device_telemetry(last_seen_at DESC)").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_telemetry_account ON device_telemetry(account_id)").run();
    _telemetryTableReady = true;
  } catch (_) {}
}

function safeDecodeMeta(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    return s.includes("%") ? decodeURIComponent(s) : s;
  } catch (_) {
    return s;
  }
}

export function normalizePlatformLabel(raw, deviceId = "") {
  const s = safeDecodeMeta(raw).toLowerCase();
  if (s === "tv" || s === "android tv" || s === "android_tv") return "Android TV";
  if (s === "mobile" || s === "android mobile" || s === "android_mobile") return "Android Mobile";
  if (s === "web" || s === "portal") return "Web";
  if (s) return safeDecodeMeta(raw).slice(0, 32);
  const id = String(deviceId || "");
  if (id.startsWith("MOB-")) return "Android Mobile";
  if (id.startsWith("WEB-")) return "Web";
  return id ? "Android TV" : "Web";
}

export function extractTelemetryMeta(request, body = {}, fallback = {}) {
  let url = null;
  try { url = new URL(request.url); } catch (_) {}
  const q = (k) => (url ? url.searchParams.get(k) || "" : "");

  const deviceId = String(
    (body && body.device_id) ||
    fallback.deviceId ||
    request.headers.get("X-Device-Id") ||
    q("device_id") ||
    ""
  ).trim().slice(0, 128);

  const deviceModel = safeDecodeMeta(
    request.headers.get("X-Device-Model") ||
    (body && (body.device_model || body.device_label)) ||
    q("model") ||
    fallback.deviceModel ||
    ""
  ).slice(0, 80);

  const platform = normalizePlatformLabel(
    request.headers.get("X-Client-Platform") ||
    (body && (body.platform || body.client_type)) ||
    q("platform") ||
    fallback.platform ||
    "",
    deviceId
  );

  const appVersion = safeDecodeMeta(
    request.headers.get("X-App-Version") ||
    (body && body.app_version) ||
    q("app_version") ||
    fallback.appVersion ||
    ""
  ).slice(0, 32);

  const currentStream = safeDecodeMeta(
    request.headers.get("X-Current-Stream") ||
    (body && body.current_stream) ||
    q("stream") ||
    fallback.currentStream ||
    ""
  ).slice(0, 120);

  return {
    deviceId,
    deviceModel,
    platform,
    appVersion,
    currentStream,
    lastIp: getClientIp(request),
  };
}

export async function recordDeviceTelemetry(env, request, opts = {}) {
  if (!env || !env.DB || !opts.accountId) return;
  try {
    await ensureTelemetryTable(env.DB);
    const meta = extractTelemetryMeta(request, opts.body || {}, opts);
    if (meta.platform === "Web" || String(meta.deviceId || "").startsWith("WEB-") || String(opts.platform || "").toLowerCase() === "web") {
      return;
    }
    const now = Number(opts.now || Date.now());
    const devId = meta.deviceId || `ACC-${opts.accountId}`;
    let model = meta.deviceModel;
    if (!model && devId) {
      const devRow = await env.DB
        .prepare("SELECT device_label, client_type FROM account_devices WHERE account_id = ? AND device_id = ?")
        .bind(opts.accountId, devId)
        .first();
      if (devRow) {
        model = devRow.device_label || "";
        if (!meta.platform && devRow.client_type) {
          meta.platform = normalizePlatformLabel(devRow.client_type, devId);
        }
      }
    }
    if (!model) {
      model = meta.platform === "Web" ? "Browser Web" : meta.platform;
    }
    const stream = meta.currentStream || opts.defaultStream || "";

    await env.DB
      .prepare(
        "INSERT INTO device_telemetry (device_id, account_id, device_model, platform, app_version, current_stream, last_ip, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(device_id) DO UPDATE SET account_id = excluded.account_id, device_model = COALESCE(NULLIF(excluded.device_model, ''), device_telemetry.device_model), platform = COALESCE(NULLIF(excluded.platform, ''), device_telemetry.platform), app_version = COALESCE(NULLIF(excluded.app_version, ''), device_telemetry.app_version), current_stream = COALESCE(NULLIF(excluded.current_stream, ''), device_telemetry.current_stream, 'În meniu'), last_ip = COALESCE(NULLIF(excluded.last_ip, ''), device_telemetry.last_ip), last_seen_at = excluded.last_seen_at"
      )
      .bind(devId, opts.accountId, model, meta.platform, meta.appVersion, stream, meta.lastIp, now)
      .run();

    await env.DB.prepare("UPDATE accounts SET last_seen_at = ? WHERE id = ?").bind(now, opts.accountId).run();
    if (meta.deviceId) {
      await env.DB
        .prepare("UPDATE account_devices SET last_seen_at = ?, device_label = COALESCE(NULLIF(?, ''), device_label) WHERE account_id = ? AND device_id = ?")
        .bind(now, meta.deviceModel, opts.accountId, meta.deviceId)
        .run();
    }
  } catch (_) {}
}
