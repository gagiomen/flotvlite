import { enforceRateLimit, getClientIp, handleOptions, jsonResponse, rateLimitResponse } from "../_shared.js";
import { cachedCompute, normalizeTmdbItem, tmdbGet } from "./_provider.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim();
  if (q.length < 2) {
    return jsonResponse({ ok: true, query: q, results: [] });
  }
  const rl = await enforceRateLimit(null, `search:${getClientIp(request)}`, 45, 60 * 1000, false);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  try {
    const cacheKey = `movies_search_v1_${q.toLowerCase()}`;
    const payload = await cachedCompute(cacheKey, 1800, async () => {
      const data = await tmdbGet("/search/multi", env, {
        query: q,
        include_adult: "false",
        page: "1",
      });
      const results = (data.results || [])
        .filter((x) => (x.media_type === "movie" || x.media_type === "tv") && (x.poster_path || x.backdrop_path))
        .map((x) => normalizeTmdbItem(x))
        .filter(Boolean)
        .slice(0, 30);
      return { ok: true, query: q, results };
    });
    return jsonResponse(payload, 200, {
      "Cache-Control": "public, max-age=120, s-maxage=600",
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare căutare" }, 502);
  }
}
