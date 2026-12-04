import { handleOptions, jsonResponse } from "../_shared.js";
import { cachedCompute, normalizeTmdbItem, tmdbGet } from "./_provider.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const type = (url.searchParams.get("type") || "movie").toLowerCase() === "series" ? "series" : "movie";
  const tmdbId = (url.searchParams.get("id") || "").trim().replace(/^(movie:|series:)/, "");
  const seasonParam = url.searchParams.get("season");

  if (!tmdbId || !/^\d+$/.test(tmdbId)) {
    return jsonResponse({ error: "Parametru id invalid" }, 400);
  }

  try {
    const cacheKey = `movies_details_v2_${type}_${tmdbId}_${seasonParam || "base"}`;
    const payload = await cachedCompute(cacheKey, 1800, async () => {
      const endpoint = type === "series" ? `/tv/${tmdbId}` : `/movie/${tmdbId}`;
      const [roData, extData, recData] = await Promise.all([
        tmdbGet(endpoint, env),
        tmdbGet(`${endpoint}/external_ids`, env).catch(() => ({})),
        tmdbGet(`${endpoint}/recommendations`, env, { page: "1" }).catch(() => ({ results: [] })),
      ]);

      let item = normalizeTmdbItem(roData, type);
      if (item && (!item.overview || item.overview.trim().length < 10)) {
        const enData = await tmdbGet(endpoint, env, { language: "en-US" }).catch(() => null);
        if (enData && enData.overview) item.overview = enData.overview;
      }
      if (item) {
        item.imdbId = (extData && extData.imdb_id) || roData.imdb_id || "";
        item.status = roData.status || "";
        item.tagline = roData.tagline || "";
      }

      let seasons = [];
      let episodes = [];
      if (type === "series" && Array.isArray(roData.seasons)) {
        seasons = roData.seasons
          .filter((s) => Number(s.season_number) > 0)
          .map((s) => ({
            seasonNumber: Number(s.season_number),
            name: s.name || `Sezonul ${s.season_number}`,
            episodeCount: Number(s.episode_count || 0),
          }));

        const targetSeason = Number(seasonParam || (seasons[0] ? seasons[0].seasonNumber : 1));
        if (targetSeason > 0) {
          const sData = await tmdbGet(`/tv/${tmdbId}/season/${targetSeason}`, env).catch(() => null);
          let enSData = null;
          if (sData && Array.isArray(sData.episodes)) {
            const needsEn = sData.episodes.some((ep) => !ep.overview);
            if (needsEn) {
              enSData = await tmdbGet(`/tv/${tmdbId}/season/${targetSeason}`, env, { language: "en-US" }).catch(() => null);
            }
            episodes = sData.episodes.map((ep, idx) => {
              const enEp = enSData && Array.isArray(enSData.episodes) ? enSData.episodes[idx] : null;
              return {
                episodeNumber: Number(ep.episode_number),
                seasonNumber: Number(targetSeason),
                name: ep.name || `Episodul ${ep.episode_number}`,
                overview: (ep.overview && ep.overview.trim()) || (enEp && enEp.overview) || "",
                runtime: Number(ep.runtime || (item ? item.runtime : 45) || 45),
                still: ep.still_path ? `https://image.tmdb.org/t/p/w500${ep.still_path}` : (item ? item.backdrop : ""),
              };
            });
          }
        }
      }

      let rawSim = (recData && Array.isArray(recData.results) && recData.results.length)
        ? recData.results
        : [];
      if (!rawSim.length) {
        const simFb = await tmdbGet(`${endpoint}/similar`, env, { page: "1" }).catch(() => ({ results: [] }));
        rawSim = (simFb && simFb.results) || [];
      }
      const similar = rawSim
        .filter((x) => x && Number(x.vote_count || 0) >= 5 && !x.adult)
        .map((x) => normalizeTmdbItem(x, type))
        .filter(Boolean)
        .slice(0, 12);

      return { ok: true, item, seasons, episodes, similar };
    });

    return jsonResponse(payload, 200, {
      "Cache-Control": "public, max-age=300, s-maxage=1800",
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare detalii titlu" }, 502);
  }
}
