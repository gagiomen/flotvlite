const DEFAULT_TMDB_KEY = "cfe422613b250f702980a3bbf9e90716";
const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG_W500 = "https://image.tmdb.org/t/p/w500";
const TMDB_IMG_W1280 = "https://image.tmdb.org/t/p/w1280";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const memCache = new Map();

export const GENRE_DEFS = [
  { key: "all", label: "Toate", movieId: null, tvId: null },
  { key: "action", label: "Acțiune", movieId: 28, tvId: 10759 },
  { key: "comedy", label: "Comedie", movieId: 35, tvId: 35 },
  { key: "animation", label: "Animație", movieId: 16, tvId: 16 },
  { key: "thriller", label: "Thriller", movieId: 53, tvId: 9648 },
  { key: "scifi", label: "SF", movieId: 878, tvId: 10765 },
  { key: "drama", label: "Dramă", movieId: 18, tvId: 18 },
];

const GENRE_NAMES_RO = {
  28: "Acțiune", 12: "Aventură", 16: "Animație", 35: "Comedie", 80: "Crimă",
  99: "Documentar", 18: "Dramă", 10751: "Familie", 14: "Fantezie", 36: "Istoric",
  27: "Horror", 10402: "Muzică", 9648: "Mister", 10749: "Romantic", 878: "SF",
  53: "Thriller", 10752: "Război", 37: "Western", 10759: "Acțiune & Aventură",
  10765: "SF & Fantezie",
};

export async function cachedCompute(cacheKey, ttlSeconds, computeFn) {
  const now = Date.now();
  const mem = memCache.get(cacheKey);
  if (mem && mem.expiresAt > now) {
    return mem.data;
  }

  let cfCache = null;
  let cfReq = null;
  try {
    if (typeof caches !== "undefined" && caches.default) {
      cfCache = caches.default;
      cfReq = new Request(`https://cache.flolite.internal/${encodeURIComponent(cacheKey)}`);
      const hit = await cfCache.match(cfReq);
      if (hit) {
        const data = await hit.json();
        memCache.set(cacheKey, { data, expiresAt: now + ttlSeconds * 1000 });
        return data;
      }
    }
  } catch {}

  const data = await computeFn();
  memCache.set(cacheKey, { data, expiresAt: now + ttlSeconds * 1000 });
  try {
    if (cfCache && cfReq && data) {
      await cfCache.put(
        cfReq,
        new Response(JSON.stringify(data), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `public, max-age=${ttlSeconds}`,
          },
        })
      );
    }
  } catch {}
  return data;
}

export async function tmdbGet(path, env, params = {}) {
  const key = (env && env.TMDB_API_KEY) || DEFAULT_TMDB_KEY;
  const qs = new URLSearchParams({ api_key: key, language: "ro-RO", ...params });
  const res = await fetch(`${TMDB_BASE}${path}?${qs.toString()}`, {
    headers: { Accept: "application/json", "User-Agent": UA },
  });
  if (!res.ok) {
    throw new Error(`TMDB HTTP ${res.status}`);
  }
  return res.json();
}

export function normalizeTmdbItem(raw, forcedType = null) {
  if (!raw || !raw.id) return null;
  const mediaType = forcedType || (raw.media_type === "tv" || raw.first_air_date ? "series" : "movie");
  const title = raw.title || raw.name || raw.original_title || raw.original_name || "Fără titlu";
  const dateStr = raw.release_date || raw.first_air_date || "";
  const year = dateStr ? Number(dateStr.slice(0, 4)) || 0 : 0;
  const genreIds = Array.isArray(raw.genre_ids)
    ? raw.genre_ids
    : (Array.isArray(raw.genres) ? raw.genres.map((g) => g.id) : []);
  const genres = Array.isArray(raw.genres) && raw.genres.length
    ? raw.genres.map((g) => GENRE_NAMES_RO[g.id] || g.name).slice(0, 3)
    : genreIds.map((id) => GENRE_NAMES_RO[id]).filter(Boolean).slice(0, 3);

  return {
    id: `${mediaType}:${raw.id}`,
    tmdbId: String(raw.id),
    imdbId: raw.imdb_id || "",
    type: mediaType,
    title,
    originalTitle: raw.original_title || raw.original_name || title,
    year,
    rating: raw.vote_average ? Number(raw.vote_average).toFixed(1) : "7.5",
    genreIds,
    genres: genres.length ? genres : ["Cinema"],
    genreText: (genres.length ? genres : ["Cinema"]).join(" • "),
    poster: raw.poster_path ? `${TMDB_IMG_W500}${raw.poster_path}` : "",
    backdrop: raw.backdrop_path ? `${TMDB_IMG_W1280}${raw.backdrop_path}` : (raw.poster_path ? `${TMDB_IMG_W500}${raw.poster_path}` : ""),
    overview: raw.overview || "",
    runtime: raw.runtime || (Array.isArray(raw.episode_run_time) && raw.episode_run_time[0]) || 0,
    adult: Boolean(raw.adult),
  };
}

export async function fetchTheIntroDb({ tmdbId, type, season = 1, episode = 1 }) {
  if (!tmdbId) return null;
  const qs = new URLSearchParams({ tmdb_id: String(tmdbId) });
  if (type === "series") {
    qs.set("season", String(Number(season) || 1));
    qs.set("episode", String(Number(episode) || 1));
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(`https://api.theintrodb.org/v3/media?${qs.toString()}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return null;

    const pickRange = (arr) => {
      if (!Array.isArray(arr) || !arr.length) return null;
      const first = arr[0];
      if (!first) return null;
      const s = first.start_ms != null ? Math.floor(Number(first.start_ms) / 1000) : null;
      const e = first.end_ms != null ? Math.floor(Number(first.end_ms) / 1000) : null;
      return { start: s, end: e };
    };
    const intro = pickRange(data.intro);
    const credits = pickRange(data.credits);
    if (!intro && !credits) return null;
    return {
      introStart: intro && intro.start != null ? intro.start : -1,
      introEnd: intro && intro.end != null ? intro.end : -1,
      creditsStart: credits && credits.start != null ? credits.start : -1,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveVixSrcSources({ type, tmdbId, origin, sessionToken, season = 1, episode = 1 }) {
  const apiUrl = type === "series"
    ? `https://vixsrc.to/api/tv/${encodeURIComponent(tmdbId)}/${Number(season) || 1}/${Number(episode) || 1}`
    : `https://vixsrc.to/api/movie/${encodeURIComponent(tmdbId)}`;
  const refPage = type === "series"
    ? `https://vixsrc.to/tv/${encodeURIComponent(tmdbId)}/${Number(season) || 1}/${Number(episode) || 1}`
    : `https://vixsrc.to/movie/${encodeURIComponent(tmdbId)}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const apiRes = await fetch(apiUrl, {
      headers: { "User-Agent": UA, Referer: refPage, Accept: "application/json" },
      signal: ctrl.signal,
    });
    if (!apiRes.ok) return [];
    const apiJson = await apiRes.json().catch(() => null);
    if (!apiJson || !apiJson.src) return [];

    const embedUrl = apiJson.src.startsWith("http") ? apiJson.src : `https://vixsrc.to${apiJson.src}`;
    const embRes = await fetch(embedUrl, {
      headers: { "User-Agent": UA, Referer: refPage },
      signal: ctrl.signal,
    });
    if (!embRes.ok) return [];
    const html = await embRes.text();

    const tokMatch = html.match(/'token'\s*:\s*'([^']+)'/);
    const expMatch = html.match(/'expires'\s*:\s*'([^']+)'/);
    const urlMatch = html.match(/window\.masterPlaylist\s*=\s*\{[\s\S]*?url\s*:\s*'([^']+)'/);
    if (!tokMatch || !expMatch || !urlMatch) return [];

    const token = tokMatch[1];
    const expires = expMatch[1];
    const basePlaylist = urlMatch[1].replace(/\\\//g, "/");
    const sep = basePlaylist.includes("?") ? "&" : "?";
    const stEnc = encodeURIComponent(sessionToken || "");

    const makeProxy = (direct) =>
      `${origin}/api/stream-proxy?st=${stEnc}&vod=1&url=${encodeURIComponent(direct)}&ref=${encodeURIComponent(embedUrl)}`;

    const directS1 = `${basePlaylist}${sep}token=${encodeURIComponent(token)}&expires=${encodeURIComponent(expires)}&cf=1`;
    const directS2 = `${basePlaylist}${sep}token=${encodeURIComponent(token)}&expires=${encodeURIComponent(expires)}&cf=0`;
    const directS3 = `${basePlaylist}${sep}token=${encodeURIComponent(token)}&expires=${encodeURIComponent(expires)}`;

    return [
      {
        id: "cinejoy-s1",
        name: "Server 1 • Cinejoy Cloud HD",
        provider: "cinejoy.pk",
        quality: "Auto / 1080p",
        type: "hls",
        directUrl: directS1,
        proxyUrl: makeProxy(directS1),
        referer: embedUrl,
        userAgent: UA,
      },
      {
        id: "cinejoy-s2",
        name: "Server 2 • Cinejoy Mirror",
        provider: "cinejoy.pk",
        quality: "Auto / 720p",
        type: "hls",
        directUrl: directS2,
        proxyUrl: makeProxy(directS2),
        referer: embedUrl,
        userAgent: UA,
      },
      {
        id: "cinejoy-s3",
        name: "Server 3 • Direct Edge",
        provider: "cinejoy.pk",
        quality: "Auto",
        type: "hls",
        directUrl: directS3,
        proxyUrl: makeProxy(directS3),
        referer: embedUrl,
        userAgent: UA,
      },
    ];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function extractBalancedJson(str, startIdx) {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = startIdx; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === "\\") { esc = true; continue; }
      if (ch === "\"") inStr = false;
      continue;
    }
    if (ch === "\"") { inStr = true; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return str.slice(startIdx, i + 1);
    }
  }
  return null;
}

export async function resolveVidSrcBuzzSources({ type, tmdbId, origin, sessionToken, season = 1, episode = 1 }) {
  const embUrl = type === "series"
    ? `https://vidsrc.buzz/embed/tv/${encodeURIComponent(tmdbId)}/${Number(season) || 1}/${Number(episode) || 1}`
    : `https://vidsrc.buzz/embed/movie/${encodeURIComponent(tmdbId)}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const embRes = await fetch(embUrl, {
      headers: { "User-Agent": UA, Referer: "https://www.2embed.cc/" },
      signal: ctrl.signal,
    });
    if (!embRes.ok) return [];
    const html = await embRes.text();
    const m = html.match(/var\s+Q\s*=\s*/);
    if (!m) return [];
    const jsonRaw = extractBalancedJson(html, m.index + m[0].length);
    if (!jsonRaw) return [];
    const qObj = JSON.parse(jsonRaw);
    const rawServers = (qObj && qObj.ssr && Array.isArray(qObj.ssr.servers)) ? qObj.ssr.servers : [];
    if (!rawServers.length) return [];

    // Prioritize English / Original servers over regional dubs
    const preferred = rawServers.filter((s) => {
      const n = String((s && s.name) || "").toLowerCase();
      return !n.includes("tamil") && !n.includes("hindi") && !n.includes("telugu") && !n.includes("malayalam");
    });
    const candidates = (preferred.length ? preferred : rawServers).slice(0, 4);
    const stEnc = encodeURIComponent(sessionToken || "");

    const resolvedList = await Promise.all(candidates.map(async (srv, idx) => {
      if (!srv || !srv.ref) return null;
      const c2 = new AbortController();
      const t2 = setTimeout(() => c2.abort(), 8500);
      try {
        const playRes = await fetch(`https://vidsrc.buzz/pl/api.php?a=play&ref=${encodeURIComponent(srv.ref)}`, {
          headers: { "User-Agent": UA, Referer: embUrl },
          signal: c2.signal,
        });
        if (!playRes.ok) return null;
        const pj = await playRes.json().catch(() => null);
        if (!pj || !pj.url) return null;
        let mediaUrl = String(pj.url);
        if (mediaUrl.startsWith("/")) mediaUrl = `https://vidsrc.buzz${mediaUrl}`;
        return {
          id: `buzz-${idx + 1}`,
          name: `${srv.name || `Server Buzz ${idx + 1}`}`,
          provider: "cinejoy.pk",
          quality: "Auto / HD",
          type: pj.type === "mp4" ? "mp4" : "hls",
          directUrl: mediaUrl,
          proxyUrl: `${origin}/api/stream-proxy?st=${stEnc}&vod=1&url=${encodeURIComponent(mediaUrl)}&ref=${encodeURIComponent("https://vidsrc.buzz/")}`,
          referer: "https://vidsrc.buzz/",
          userAgent: UA,
        };
      } catch {
        return null;
      } finally {
        clearTimeout(t2);
      }
    }));

    return resolvedList.filter(Boolean);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOpenSubtitles({ imdbId, type, season = 1, episode = 1, origin, sessionToken }) {
  if (!imdbId || !imdbId.startsWith("tt")) return [];
  const subEndpoint = type === "series"
    ? `https://opensubtitles-v3.strem.io/subtitles/series/${encodeURIComponent(imdbId)}:${Number(season) || 1}:${Number(episode) || 1}.json`
    : `https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(imdbId)}.json`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8500);
  try {
    const res = await fetch(subEndpoint, { headers: { "User-Agent": UA }, signal: ctrl.signal });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    const list = (data && Array.isArray(data.subtitles)) ? data.subtitles : [];
    const ro = [];
    const en = [];
    const other = [];
    const stEnc = encodeURIComponent(sessionToken || "");

    for (const s of list) {
      if (!s || !s.url) continue;
      const lang = String(s.lang || "").toLowerCase();
      const isRo = lang === "ron" || lang === "rum" || lang === "ro";
      const isEn = lang === "eng" || lang === "en";
      const label = isRo ? `🇷🇴 Română (${ro.length + 1})` : isEn ? `🇬🇧 Engleză (${en.length + 1})` : `🌐 ${lang.toUpperCase()}`;
      const item = {
        id: String(s.id || `${lang}-${ro.length + en.length + other.length}`),
        lang: isRo ? "ro" : isEn ? "en" : lang,
        label,
        rawUrl: s.url,
        vttUrl: `${origin}/api/movies/subtitle?st=${stEnc}&format=vtt&url=${encodeURIComponent(s.url)}`,
        srtUrl: `${origin}/api/movies/subtitle?st=${stEnc}&format=srt&url=${encodeURIComponent(s.url)}`,
      };
      if (isRo && ro.length < 4) ro.push(item);
      else if (isEn && en.length < 4) en.push(item);
      else if (other.length < 2) other.push(item);
    }
    return [...ro, ...en, ...other];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
