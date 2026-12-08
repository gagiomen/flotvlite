import {
  extractBearerOrParamToken,
  handleOptions,
  jsonResponse,
  recordDeviceTelemetry,
  verifyActiveSessionWithDb,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

let syncColumnsReady = false;
async function ensureWatchlistColumn(db) {
  if (syncColumnsReady) return;
  try {
    await db.prepare("ALTER TABLE cloud_sync ADD COLUMN watchlist_json TEXT NOT NULL DEFAULT '[]'").run();
  } catch (_) {}
  try {
    await db.prepare("ALTER TABLE cloud_sync ADD COLUMN prefs_json TEXT NOT NULL DEFAULT '{}'").run();
  } catch (_) {}
  syncColumnsReady = true;
}

export function normalizePrefs(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const pin = /^\d{4}$/.test(String(obj.parental_pin || "").trim())
    ? String(obj.parental_pin).trim()
    : "0000";
  const out = {
    parental_pin: pin,
    adult_unlocked: Boolean(obj.adult_unlocked),
    updatedAt: Number(obj.updatedAt || 0),
  };
  const scalarKeys = [
    "pref_sub_lang",
    "pref_sub_lang_sec",
    "pref_vod_quality",
    "pref_default_quality",
    "pref_default_sub_lang",
  ];
  for (const k of scalarKeys) {
    if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).length > 0) {
      out[k] = String(obj[k]).slice(0, 32);
    }
  }
  if (obj.sub_font_sp !== undefined && obj.sub_font_sp !== null) {
    const f = Number(obj.sub_font_sp);
    if (Number.isFinite(f) && f >= 10 && f <= 60) out.sub_font_sp = Math.round(f);
  }
  if (obj.sub_yellow !== undefined && obj.sub_yellow !== null) {
    out.sub_yellow = Boolean(obj.sub_yellow);
  }
  if (obj.sub_bg_mode !== undefined && obj.sub_bg_mode !== null) {
    const m = Number(obj.sub_bg_mode);
    if (Number.isFinite(m) && m >= 0 && m <= 5) out.sub_bg_mode = Math.round(m);
  }
  if (Array.isArray(obj.tv_category_order)) {
    out.tv_category_order = obj.tv_category_order.slice(0, 50).map((x) => String(x));
  }
  if (obj.channel_orders && typeof obj.channel_orders === "object" && !Array.isArray(obj.channel_orders)) {
    const co = {};
    for (const [k, v] of Object.entries(obj.channel_orders)) {
      if (Array.isArray(v)) co[String(k).slice(0, 64)] = v.slice(0, 600).map((x) => String(x));
    }
    out.channel_orders = co;
  }
  if (obj.channel_prefs && typeof obj.channel_prefs === "object" && !Array.isArray(obj.channel_prefs)) {
    const cp = {};
    let count = 0;
    for (const [chId, val] of Object.entries(obj.channel_prefs)) {
      if (count++ >= 400) break;
      if (val && typeof val === "object") {
        const entry = {};
        if (val.ar !== undefined) entry.ar = Number(val.ar) || 0;
        if (val.sub !== undefined && val.sub !== null) entry.sub = String(val.sub).slice(0, 24);
        if (val.audio !== undefined && val.audio !== null) entry.audio = String(val.audio).slice(0, 24);
        if (val.stream_idx !== undefined) entry.stream_idx = Number(val.stream_idx) || 0;
        if (Object.keys(entry).length > 0) cp[String(chId).slice(0, 120)] = entry;
      }
    }
    out.channel_prefs = cp;
  }
  return out;
}

function mergePrefs(cur, incoming) {
  const base = normalizePrefs(cur);
  const inc = incoming && typeof incoming === "object" ? incoming : {};
  const merged = {
    ...base,
    ...inc,
    updatedAt: Date.now(),
  };
  if (base.channel_orders || inc.channel_orders) {
    merged.channel_orders = {
      ...(base.channel_orders || {}),
      ...(inc.channel_orders && typeof inc.channel_orders === "object" ? inc.channel_orders : {}),
    };
  }
  if (base.channel_prefs || inc.channel_prefs) {
    const cp = { ...(base.channel_prefs || {}) };
    if (inc.channel_prefs && typeof inc.channel_prefs === "object") {
      for (const [chId, val] of Object.entries(inc.channel_prefs)) {
        if (val && typeof val === "object") {
          cp[chId] = { ...(cp[chId] || {}), ...val };
        }
      }
    }
    merged.channel_prefs = cp;
  }
  return normalizePrefs(merged);
}

function mergeFavorites(existing, incoming, replaceMode = false) {
  if (replaceMode) {
    const out = [];
    const seen = new Set();
    for (const x of incoming || []) {
      const v = String(x || "").trim();
      if (v && !seen.has(v)) {
        seen.add(v);
        out.push(v);
      }
    }
    return out.slice(0, 200);
  }
  const out = [];
  const seen = new Set();
  for (const x of [...(incoming || []), ...(existing || [])]) {
    const v = String(x || "").trim();
    if (v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out.slice(0, 200);
}

function mergeWatchlist(existing, incoming, replaceMode = false) {
  const byId = new Map();
  const list = replaceMode ? (incoming || []) : [...(incoming || []), ...(existing || [])];
  for (const raw of list) {
    if (!raw) continue;
    const item = typeof raw === "string" ? { id: raw } : raw;
    const id = String(item.id || item.mediaId || "").trim();
    if (!id) continue;
    const prev = byId.get(id);
    const ts = Number(item.updatedAt || item.addedAt || 0);
    const prevTs = prev ? Number(prev.updatedAt || prev.addedAt || 0) : -1;
    if (!prev || ts >= prevTs) {
      byId.set(id, {
        id,
        tmdbId: String(item.tmdbId || id.replace(/^(movie:|series:)/, "")),
        imdbId: String(item.imdbId || ""),
        type: item.type === "series" ? "series" : "movie",
        title: String(item.title || ""),
        year: Number(item.year || 0),
        rating: String(item.rating || "7.5"),
        genreText: String(item.genreText || ""),
        poster: String(item.poster || ""),
        backdrop: String(item.backdrop || ""),
        overview: String(item.overview || ""),
        addedAt: ts || Date.now(),
        updatedAt: ts || Date.now(),
      });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 120);
}

function mergeVodProgress(existing, incoming) {
  const byKey = new Map();
  for (const item of [...(existing || []), ...(incoming || [])]) {
    if (!item || (!item.title && !item.videoUrl && !item.id && !item.mediaId)) continue;
    const cat = String(item.catalog || (item.mediaId ? "MOVIES" : "CARTOONIX")).toUpperCase();
    const mediaId = String(item.mediaId || item.id || "");
    const season = Number(item.season || 1);
    const ep = Number(item.episode || item.episodeNumber || 1);
    const key = cat === "MOVIES"
      ? `MOVIES::${mediaId.toLowerCase()}::S${season}E${ep}`
      : `${cat}::${String(item.id || item.title || "").toLowerCase()}::${ep}`;

    const prev = byKey.get(key);
    const ts = Number(item.updatedAt || item.timestamp || 0);
    const prevTs = prev ? Number(prev.updatedAt || prev.timestamp || 0) : -1;
    if (!prev || ts >= prevTs) {
      const posSec = Number(item.positionSeconds != null ? item.positionSeconds : Math.floor(Number(item.positionMs || 0) / 1000));
      const durSec = Number(item.durationSeconds != null ? item.durationSeconds : Math.floor(Number(item.durationMs || 0) / 1000));
      const posMs = Number(item.positionMs != null ? item.positionMs : posSec * 1000);
      const durMs = Number(item.durationMs != null ? item.durationMs : durSec * 1000);
      const pct = durSec > 0 ? Math.floor((posSec * 100) / durSec) : 0;
      const completed = Boolean(item.completed || pct >= 92);

      byKey.set(key, {
        id: String(item.id || mediaId),
        mediaId: mediaId || String(item.id || ""),
        type: item.type === "series" ? "series" : (item.type === "movie" ? "movie" : (cat === "CARTOONIX" ? "series" : "movie")),
        title: String(item.title || ""),
        subtitle: String(item.subtitle || ""),
        videoUrl: String(item.videoUrl || ""),
        posterUrl: String(item.posterUrl || item.poster || ""),
        backdropUrl: String(item.backdropUrl || item.backdrop || ""),
        catalog: cat,
        channel: String(item.channel || ""),
        season,
        episode: ep,
        episodeNumber: ep,
        positionSeconds: posSec,
        durationSeconds: durSec,
        positionMs: posMs,
        durationMs: durMs,
        completed,
        deleted: Boolean(item.deleted),
        updatedAt: ts || Date.now(),
        timestamp: ts || Date.now(),
      });
    }
  }
  const now = Date.now();
  const maxAgeMs = 30 * 24 * 60 * 60 * 1000;
  return Array.from(byKey.values())
    .filter((it) => !it.deleted || (now - (it.updatedAt || 0)) < maxAgeMs)
    .sort((a, b) => (b.updatedAt || b.timestamp || 0) - (a.updatedAt || a.timestamp || 0))
    .slice(0, 100);
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  const token = extractBearerOrParamToken(request);
  const auth = await verifyActiveSessionWithDb(env, token);
  if (!auth || !auth.account) return jsonResponse({ error: "Sesiune invalidă" }, 401);

  await recordDeviceTelemetry(env, request, {
    accountId: auth.account.id,
    deviceId: auth.deviceId || "",
  });

  await ensureWatchlistColumn(env.DB);
  const row = await env.DB
    .prepare("SELECT favorites_json, vod_progress_json, watchlist_json, prefs_json, updated_at FROM cloud_sync WHERE account_id = ?")
    .bind(auth.account.id)
    .first();

  const updatedAt = row ? Number(row.updated_at || 0) : 0;
  const reqUrl = new URL(request.url);
  const since = Number(reqUrl.searchParams.get("since") || 0);
  if (since > 0 && updatedAt <= since) {
    return jsonResponse({
      ok: true,
      unchanged: true,
      updated_at: updatedAt,
    });
  }

  let favorites = [];
  let vodProgress = [];
  let watchlist = [];
  let prefs = normalizePrefs({});
  try { favorites = JSON.parse((row && row.favorites_json) || "[]"); } catch {}
  try { vodProgress = JSON.parse((row && row.vod_progress_json) || "[]"); } catch {}
  try { watchlist = JSON.parse((row && row.watchlist_json) || "[]"); } catch {}
  try { prefs = normalizePrefs(JSON.parse((row && row.prefs_json) || "{}")); } catch {}

  return jsonResponse({
    ok: true,
    unchanged: false,
    favorites,
    vod_progress: vodProgress,
    watchlist,
    prefs,
    updated_at: updatedAt,
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  try {
    const body = await request.json();
    const token = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
    const auth = await verifyActiveSessionWithDb(env, token);
    if (!auth || !auth.account) return jsonResponse({ error: "Sesiune invalidă" }, 401);

    await recordDeviceTelemetry(env, request, {
      accountId: auth.account.id,
      deviceId: auth.deviceId || "",
      body,
    });

    await ensureWatchlistColumn(env.DB);
    const row = await env.DB
      .prepare("SELECT favorites_json, vod_progress_json, watchlist_json, prefs_json FROM cloud_sync WHERE account_id = ?")
      .bind(auth.account.id)
      .first();

    let curFavs = [];
    let curVod = [];
    let curWatch = [];
    let curPrefs = normalizePrefs({});
    try { curFavs = JSON.parse((row && row.favorites_json) || "[]"); } catch {}
    try { curVod = JSON.parse((row && row.vod_progress_json) || "[]"); } catch {}
    try { curWatch = JSON.parse((row && row.watchlist_json) || "[]"); } catch {}
    try { curPrefs = normalizePrefs(JSON.parse((row && row.prefs_json) || "{}")); } catch {}

    const nextFavs = Array.isArray(body.favorites)
      ? mergeFavorites(curFavs, body.favorites, body.replace_favorites !== false && body.merge !== true)
      : curFavs;

    const nextVod = Array.isArray(body.vod_progress)
      ? mergeVodProgress(curVod, body.vod_progress)
      : curVod;

    const nextWatch = Array.isArray(body.watchlist)
      ? mergeWatchlist(curWatch, body.watchlist, body.replace_watchlist === true)
      : curWatch;

    let nextPrefs = curPrefs;
    if (body.prefs && typeof body.prefs === "object") {
      nextPrefs = mergePrefs(curPrefs, body.prefs);
    }

    const now = Date.now();
    await env.DB
      .prepare(
        "INSERT INTO cloud_sync (account_id, favorites_json, vod_progress_json, watchlist_json, prefs_json, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET favorites_json = excluded.favorites_json, vod_progress_json = excluded.vod_progress_json, watchlist_json = excluded.watchlist_json, prefs_json = excluded.prefs_json, updated_at = excluded.updated_at"
      )
      .bind(auth.account.id, JSON.stringify(nextFavs), JSON.stringify(nextVod), JSON.stringify(nextWatch), JSON.stringify(nextPrefs), now)
      .run();

    return jsonResponse({
      ok: true,
      favorites: nextFavs,
      vod_progress: nextVod,
      watchlist: nextWatch,
      prefs: nextPrefs,
      updated_at: now,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Cloud sync error" }, 400);
  }
}
