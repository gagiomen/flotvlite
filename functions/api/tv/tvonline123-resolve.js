import { extractBearerOrParamToken, handleOptions, jsonResponse, verifyActiveSessionWithDb } from "../_shared.js";

const BASE_URL = "https://www.tvonline123.eu";
const REFERER = "https://www.tvonline123.eu/";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const REFRESH_MARGIN_MS = 15 * 60 * 1000;
const MIN_CACHE_MS = 60 * 1000;

let cachedCookies = "";
const streamCache = new Map();

function collectSetCookies(headers, map) {
  let list = [];
  if (typeof headers.getSetCookie === "function") {
    list = headers.getSetCookie();
  } else {
    const raw = headers.get("set-cookie");
    if (raw) {
      // Split cookies safely without splitting Expires=Day, DD Mon YYYY
      list = raw.split(/,(?=\s*[^;=,\s]+=)/);
    }
  }
  for (const val of list) {
    if (!val) continue;
    const kv = val.split(";")[0].trim();
    const eq = kv.indexOf("=");
    if (eq > 0) {
      const k = kv.slice(0, eq).trim();
      const v = kv.slice(eq + 1).trim();
      if (v && v.toLowerCase() !== "deleted") {
        map.set(k, v);
      }
    }
  }
}

function formatCookies(map) {
  const parts = [];
  for (const [k, v] of map.entries()) {
    parts.push(`${k}=${v}`);
  }
  return parts.join("; ");
}

async function loginToTvOnline123(env) {
  const user = String((env && env.TVONLINE123_USER) || "").trim();
  const pass = String((env && env.TVONLINE123_PASS) || "");
  if (!user || !pass) {
    throw new Error("MISSING_CREDENTIALS");
  }

  const cookieMap = new Map();

  // Step 1: initial GET /logare/ to obtain TVSESSID
  const r0 = await fetch(`${BASE_URL}/logare/`, {
    method: "GET",
    redirect: "manual",
    headers: { "User-Agent": BROWSER_UA },
  });
  collectSetCookies(r0.headers, cookieMap);

  // Step 2: POST credentials with remember=1
  const body = new URLSearchParams({
    username: user,
    password: pass,
    remember: "1",
  }).toString();

  const headers = {
    "User-Agent": BROWSER_UA,
    Referer: `${BASE_URL}/logare/`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  const preCookie = formatCookies(cookieMap);
  if (preCookie) headers.Cookie = preCookie;

  const r1 = await fetch(`${BASE_URL}/logare/`, {
    method: "POST",
    redirect: "manual",
    headers,
    body,
  });
  collectSetCookies(r1.headers, cookieMap);

  const cookieStr = formatCookies(cookieMap);
  if ((r1.status === 200 || r1.status === 302 || r1.status === 303) && cookieStr) {
    cachedCookies = cookieStr;
    return cookieStr;
  }
  throw new Error(`LOGIN_FAILED_${r1.status}`);
}

function decodeHObfusPayload(raw) {
  try {
    if (!raw || raw.length < 16) return null;
    const tail8 = raw.slice(-8);
    const step = parseInt(tail8.slice(4, 6), 16);
    const start = parseInt(tail8.slice(6, 8), 16);
    if (!Number.isFinite(step) || !Number.isFinite(start)) return null;

    const hex = raw
      .slice(0, -8)
      .replace(/X/gi, "E")
      .replace(/Y/gi, "B")
      .replace(/[^0-9a-f]/gi, "0");

    const inv = new Array(256);
    let idx = start & 0xff;
    for (let i = 0; i < 256; i++) {
      inv[idx] = i;
      idx = (idx + step) & 0xff;
    }

    const len = hex.length & ~1;
    let pct = "";
    for (let i = 0; i < len; i += 2) {
      const v = parseInt(hex.slice(i, i + 2), 16);
      const b = (v - inv[(i / 2) & 0xff] + 256) & 0xff;
      pct += "%" + (b < 16 ? "0" : "") + b.toString(16);
    }
    return decodeURIComponent(pct);
  } catch {
    return null;
  }
}

function pickBestSourceUrl(jsonStr) {
  try {
    const arr = JSON.parse(jsonStr);
    if (!Array.isArray(arr)) return null;
    let fallback = null;
    for (const item of arr) {
      if (!item || !item.source_url) continue;
      const u = String(item.source_url).trim();
      const t = String(item.source_type || "").trim().toLowerCase();
      if (!u) continue;
      if (t === "m3u8" || u.includes(".m3u8")) return u;
      if (!fallback && t !== "iframe") fallback = u;
    }
    return fallback;
  } catch {
    return null;
  }
}

function extractStreamUrlFromHtml(html) {
  if (!html) return null;
  const obfRe = /<script[^>]*>(\s*;Function\([\s\S]*?)<\/script>/gi;
  const payloadRe = /[A-Za-z0-9_]{20,}=\\+"([^\\"]{4000,})/g;
  const sourcesRe = /const\s+sources\s*=\s*(\[[\s\S]*?\]);/;

  let m;
  while ((m = obfRe.exec(html)) !== null) {
    const body = m[1];
    if (!body || body.length < 10000) continue;
    payloadRe.lastIndex = 0;
    let pm;
    while ((pm = payloadRe.exec(body)) !== null) {
      const decoded = decodeHObfusPayload(pm[1]);
      if (!decoded) continue;
      const sm = sourcesRe.exec(decoded);
      if (sm) {
        const picked = pickBestSourceUrl(sm[1]);
        if (picked) return picked;
      }
    }
  }
  return null;
}

function computeExpiryMs(url) {
  const now = Date.now();
  const m = /[?&]token=[^-&]+-[^-&]+-(\d{9,11})-(\d{9,11})/.exec(url);
  if (m) {
    const endMs = Number(m[1]) * 1000;
    if (endMs - REFRESH_MARGIN_MS > now + MIN_CACHE_MS) {
      return endMs - REFRESH_MARGIN_MS;
    }
    if (endMs > now + 30000) {
      return endMs - 30000;
    }
  }
  return now + DEFAULT_TTL_MS;
}

async function fetchAndExtract(slug, cookies) {
  const res = await fetch(`${BASE_URL}/tvlive/?url=${encodeURIComponent(slug)}`, {
    method: "GET",
    headers: {
      "User-Agent": BROWSER_UA,
      Referer: REFERER,
      Cookie: cookies,
    },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const streamUrl = extractStreamUrlFromHtml(html);
  if (!streamUrl) return null;
  return {
    stream_url: streamUrl,
    referer: REFERER,
    expires_at_ms: computeExpiryMs(streamUrl),
  };
}

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const st = extractBearerOrParamToken(request);
  const session = await verifyActiveSessionWithDb(env, st);
  if (!session) {
    return jsonResponse({ error: "Sesiune expirată sau invalidă" }, 403);
  }

  const slug = (url.searchParams.get("slug") || "").trim().toLowerCase();
  if (!slug || !/^[a-z0-9-]{2,64}$/.test(slug)) {
    return jsonResponse({ error: "Parametru slug invalid" }, 400);
  }

  if (!env || !env.TVONLINE123_USER || !env.TVONLINE123_PASS) {
    return jsonResponse(
      { error: "Serviciu neconfigurat pe server (lipsesc secretele TVONLINE123_USER / TVONLINE123_PASS)" },
      503
    );
  }

  const forceRefresh = url.searchParams.get("refresh") === "1";
  const now = Date.now();
  if (!forceRefresh) {
    const cached = streamCache.get(slug);
    if (cached && now < cached.expires_at_ms) {
      return jsonResponse({ ok: true, ...cached, cached: true });
    }
  } else {
    streamCache.delete(slug);
  }

  try {
    let cookies = cachedCookies;
    if (!cookies) {
      cookies = await loginToTvOnline123(env);
    }

    let result = await fetchAndExtract(slug, cookies);
    if (!result) {
      cachedCookies = "";
      cookies = await loginToTvOnline123(env);
      result = await fetchAndExtract(slug, cookies);
    }

    if (!result) {
      return jsonResponse({ error: "Nu s-a putut extrage sursa streamului" }, 502);
    }

    streamCache.set(slug, result);
    return jsonResponse({ ok: true, ...result, cached: false });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare rezolvare stream" }, 502);
  }
}
