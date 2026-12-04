import { handleOptions, jsonResponse } from "../_shared.js";
import { cachedCompute, GENRE_DEFS, normalizeTmdbItem, tmdbGet } from "./_provider.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const genre = (url.searchParams.get("genre") || "all").trim().toLowerCase();
  const filterType = (url.searchParams.get("type") || "all").trim().toLowerCase(); // all | movie | series | top_rated | collections
  const page = Math.max(1, Math.min(5, Number(url.searchParams.get("page") || 1)));
  const includeAdult = url.searchParams.get("include_adult") === "1";

  try {
    const cacheKey = `movies_catalog_v3_${filterType}_${genre}_${page}_${includeAdult ? 1 : 0}`;
    const payload = await cachedCompute(cacheKey, 2700, async () => {
      const gDef = GENRE_DEFS.find((g) => g.key === genre) || GENRE_DEFS[0];
      const todayIso = new Date().toISOString().slice(0, 10);
      const isReleased = (raw) => {
        if (!raw) return false;
        if (!includeAdult && raw.adult) return false;
        const d = raw.release_date || raw.first_air_date || "";
        if (d && d > todayIso) return false;
        return Number(raw.vote_count || 0) >= 5;
      };

      const sortParam = filterType === "top_rated" ? "vote_average.desc" : "popularity.desc";
      const minVotes = filterType === "top_rated" ? "250" : "5";

      if (gDef.key !== "all" || filterType === "movie" || filterType === "series" || filterType === "top_rated") {
        const movieParams = {
          sort_by: sortParam,
          "vote_count.gte": minVotes,
          page: String(page),
          include_adult: includeAdult ? "true" : "false",
        };
        const tvParams = {
          sort_by: sortParam,
          "vote_count.gte": minVotes,
          page: String(page),
          include_adult: includeAdult ? "true" : "false",
        };
        if (gDef.key !== "all") {
          movieParams.with_genres = String(gDef.movieId);
          tvParams.with_genres = String(gDef.tvId);
        }

        const [mRes, tvRes] = await Promise.all([
          filterType === "series" ? Promise.resolve({ results: [] }) : tmdbGet("/discover/movie", env, movieParams),
          filterType === "movie" ? Promise.resolve({ results: [] }) : tmdbGet("/discover/tv", env, tvParams),
        ]);
        const movies = (mRes.results || []).filter(isReleased).map((x) => normalizeTmdbItem(x, "movie")).filter(Boolean);
        const series = (tvRes.results || []).filter(isReleased).map((x) => normalizeTmdbItem(x, "series")).filter(Boolean);
        const merged = [];
        const maxLen = Math.max(movies.length, series.length);
        for (let i = 0; i < maxLen; i++) {
          if (movies[i]) merged.push(movies[i]);
          if (series[i]) merged.push(series[i]);
        }
        const heroCarousel = merged.filter((x) => x.backdrop && x.overview).slice(0, 5);
        return {
          ok: true,
          genre: gDef.key,
          filterType,
          genres: GENRE_DEFS.map(({ key, label }) => ({ key, label })),
          hero: heroCarousel[0] || merged[0] || null,
          heroCarousel: heroCarousel.length ? heroCarousel : merged.slice(0, 5),
          popularMovies: movies.slice(0, 20),
          trendingSeries: series.slice(0, 20),
          topRated: merged.slice(0, 20),
          recent: merged.slice(0, 20),
          collections: [],
          items: merged,
        };
      }

      const [trendAll, popMovies, trendTv, nowPlaying, onTheAir, topMoviesRes, topTvRes, col1, col2, col3, col4] = await Promise.all([
        tmdbGet("/trending/all/week", env, { page: "1" }),
        tmdbGet("/movie/popular", env, { page: String(page) }),
        tmdbGet("/trending/tv/week", env, { page: String(page) }),
        tmdbGet("/movie/now_playing", env, { page: "1" }),
        tmdbGet("/tv/on_the_air", env, { page: "1" }),
        tmdbGet("/movie/top_rated", env, { page: "1" }).catch(() => ({ results: [] })),
        tmdbGet("/tv/top_rated", env, { page: "1" }).catch(() => ({ results: [] })),
        tmdbGet("/collection/86311", env).catch(() => null),   // Avengers
        tmdbGet("/collection/404609", env).catch(() => null),  // John Wick
        tmdbGet("/collection/1241", env).catch(() => null),    // Harry Potter
        tmdbGet("/collection/726871", env).catch(() => null),  // Dune
      ]);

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

      const topM = (topMoviesRes.results || []).filter(isReleased).map((x) => normalizeTmdbItem(x, "movie")).filter(Boolean);
      const topT = (topTvRes.results || []).filter(isReleased).map((x) => normalizeTmdbItem(x, "series")).filter(Boolean);
      const topRated = [];
      for (let i = 0; i < 10; i++) {
        if (topM[i]) topRated.push(topM[i]);
        if (topT[i]) topRated.push(topT[i]);
      }

      const collections = [];
      for (const c of [col1, col2, col3, col4]) {
        if (c && Array.isArray(c.parts)) {
          for (const part of c.parts) {
            const ni = normalizeTmdbItem(part, "movie");
            if (ni) collections.push(ni);
          }
        }
      }

      const heroPool = trendingItems.filter((x) => x.backdrop && x.overview);
      const heroCarousel = (heroPool.length ? heroPool : popularMovies).slice(0, 5);
      const hero = heroCarousel[0] || popularMovies[0] || trendingItems[0] || null;

      return {
        ok: true,
        genre: "all",
        filterType: "all",
        genres: GENRE_DEFS.map(({ key, label }) => ({ key, label })),
        hero,
        heroCarousel,
        popularMovies: popularMovies.slice(0, 20),
        trendingSeries: trendingSeries.slice(0, 20),
        topRated: topRated.slice(0, 20),
        recent: recent.slice(0, 20),
        collections: collections.slice(0, 20),
      };
    });

    return jsonResponse(payload, 200, {
      "Cache-Control": "public, max-age=300, s-maxage=1800",
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare încărcare catalog Filme & Seriale" }, 502);
  }
}
