import { handleOptions, jsonResponse } from "../_shared.js";
import { cachedCompute, GENRE_DEFS, normalizeTmdbItem, tmdbGet } from "./_provider.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const genre = (url.searchParams.get("genre") || "all").trim().toLowerCase();
  const page = Math.max(1, Math.min(5, Number(url.searchParams.get("page") || 1)));

  try {
    const cacheKey = `movies_catalog_v2_${genre}_${page}`;
    const payload = await cachedCompute(cacheKey, 2700, async () => {
      const gDef = GENRE_DEFS.find((g) => g.key === genre) || GENRE_DEFS[0];

      if (gDef.key !== "all") {
        const [mRes, tvRes] = await Promise.all([
          tmdbGet("/discover/movie", env, {
            with_genres: String(gDef.movieId),
            sort_by: "popularity.desc",
            page: String(page),
          }),
          tmdbGet("/discover/tv", env, {
            with_genres: String(gDef.tvId),
            sort_by: "popularity.desc",
            page: String(page),
          }),
        ]);
        const movies = (mRes.results || []).map((x) => normalizeTmdbItem(x, "movie")).filter(Boolean);
        const series = (tvRes.results || []).map((x) => normalizeTmdbItem(x, "series")).filter(Boolean);
        const merged = [];
        const maxLen = Math.max(movies.length, series.length);
        for (let i = 0; i < maxLen; i++) {
          if (movies[i]) merged.push(movies[i]);
          if (series[i]) merged.push(series[i]);
        }
        return {
          ok: true,
          genre: gDef.key,
          genres: GENRE_DEFS.map(({ key, label }) => ({ key, label })),
          hero: merged[0] || null,
          popularMovies: movies.slice(0, 18),
          trendingSeries: series.slice(0, 18),
          recent: merged.slice(0, 18),
          items: merged,
        };
      }

      const [trendAll, popMovies, trendTv, nowPlaying, onTheAir] = await Promise.all([
        tmdbGet("/trending/all/week", env, { page: "1" }),
        tmdbGet("/movie/popular", env, { page: String(page) }),
        tmdbGet("/trending/tv/week", env, { page: String(page) }),
        tmdbGet("/movie/now_playing", env, { page: "1" }),
        tmdbGet("/tv/on_the_air", env, { page: "1" }),
      ]);

      const todayIso = new Date().toISOString().slice(0, 10);
      const isReleased = (raw) => {
        if (!raw) return false;
        const d = raw.release_date || raw.first_air_date || "";
        if (d && d > todayIso) return false;
        return Number(raw.vote_count || 0) >= 5;
      };

      const trendingItems = (trendAll.results || [])
        .filter((x) => (x.media_type === "movie" || x.media_type === "tv") && isReleased(x))
        .map((x) => normalizeTmdbItem(x))
        .filter(Boolean);

      const popularMovies = (popMovies.results || []).filter(isReleased).map((x) => normalizeTmdbItem(x, "movie")).filter(Boolean);
      const trendingSeries = (trendTv.results || []).filter(isReleased).map((x) => normalizeTmdbItem(x, "series")).filter(Boolean);

      const recentMovies = (nowPlaying.results || []).filter(isReleased).map((x) => normalizeTmdbItem(x, "movie")).filter(Boolean);
      const recentSeries = (onTheAir.results || []).filter(isReleased).map((x) => normalizeTmdbItem(x, "series")).filter(Boolean);
      const recent = [];
      for (let i = 0; i < 10; i++) {
        if (recentMovies[i]) recent.push(recentMovies[i]);
        if (recentSeries[i]) recent.push(recentSeries[i]);
      }

      const hero = trendingItems.find((x) => x.backdrop && x.overview) || popularMovies[0] || trendingItems[0] || null;

      return {
        ok: true,
        genre: "all",
        genres: GENRE_DEFS.map(({ key, label }) => ({ key, label })),
        hero,
        popularMovies: popularMovies.slice(0, 20),
        trendingSeries: trendingSeries.slice(0, 20),
        recent: recent.slice(0, 20),
      };
    });

    return jsonResponse(payload);
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare încărcare catalog Filme & Seriale" }, 502);
  }
}
