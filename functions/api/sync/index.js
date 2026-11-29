import {
  extractBearerOrParamToken,
  handleOptions,
  jsonResponse,
  verifyActiveSessionWithDb,
} from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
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

function mergeVodProgress(existing, incoming) {
  const byKey = new Map();
  for (const item of [...(existing || []), ...(incoming || [])]) {
    if (!item || (!item.title && !item.videoUrl && !item.id)) continue;
    const key = `${String(item.catalog || "CARTOONIX").toUpperCase()}::${String(item.id || item.title || "").toLowerCase()}::${Number(item.episodeNumber || 1)}`;
    const prev = byKey.get(key);
    const ts = Number(item.timestamp || item.updatedAt || 0);
    const prevTs = prev ? Number(prev.timestamp || prev.updatedAt || 0) : -1;
    if (!prev || ts >= prevTs) {
      byKey.set(key, {
        id: String(item.id || ""),
        title: String(item.title || ""),
        subtitle: String(item.subtitle || ""),
        videoUrl: String(item.videoUrl || ""),
        posterUrl: String(item.posterUrl || ""),
        catalog: String(item.catalog || "CARTOONIX").toUpperCase(),
        channel: String(item.channel || ""),
        episodeNumber: Number(item.episodeNumber || 1),
        positionMs: Number(item.positionMs || 0),
        durationMs: Number(item.durationMs || 0),
        timestamp: ts || Date.now(),
      });
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(0, 40);
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);

  const token = extractBearerOrParamToken(request);
  const auth = await verifyActiveSessionWithDb(env, token);
  if (!auth || !auth.account) return jsonResponse({ error: "Sesiune invalidă" }, 401);

  const row = await env.DB
    .prepare("SELECT favorites_json, vod_progress_json, updated_at FROM cloud_sync WHERE account_id = ?")
    .bind(auth.account.id)
    .first();

  let favorites = [];
  let vodProgress = [];
  try { favorites = JSON.parse((row && row.favorites_json) || "[]"); } catch {}
  try { vodProgress = JSON.parse((row && row.vod_progress_json) || "[]"); } catch {}

  return jsonResponse({
    ok: true,
    favorites,
    vod_progress: vodProgress,
    updated_at: row ? Number(row.updated_at) : 0,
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

    const row = await env.DB
      .prepare("SELECT favorites_json, vod_progress_json FROM cloud_sync WHERE account_id = ?")
      .bind(auth.account.id)
      .first();

    let curFavs = [];
    let curVod = [];
    try { curFavs = JSON.parse((row && row.favorites_json) || "[]"); } catch {}
    try { curVod = JSON.parse((row && row.vod_progress_json) || "[]"); } catch {}

    const nextFavs = Array.isArray(body.favorites)
      ? mergeFavorites(curFavs, body.favorites, body.replace_favorites !== false && body.merge !== true)
      : curFavs;

    const nextVod = Array.isArray(body.vod_progress)
      ? mergeVodProgress(curVod, body.vod_progress)
      : curVod;

    const now = Date.now();
    await env.DB
      .prepare(
        "INSERT INTO cloud_sync (account_id, favorites_json, vod_progress_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET favorites_json = excluded.favorites_json, vod_progress_json = excluded.vod_progress_json, updated_at = excluded.updated_at"
      )
      .bind(auth.account.id, JSON.stringify(nextFavs), JSON.stringify(nextVod), now)
      .run();

    return jsonResponse({
      ok: true,
      favorites: nextFavs,
      vod_progress: nextVod,
      updated_at: now,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Cloud sync error" }, 400);
  }
}
