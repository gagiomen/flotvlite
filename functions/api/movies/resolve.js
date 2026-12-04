import { extractBearerOrParamToken, handleOptions, jsonResponse, verifyActiveSessionWithDb } from "../_shared.js";
import { fetchOpenSubtitles, fetchTheIntroDb, resolveVidSrcBuzzSources, resolveVixSrcSources, tmdbGet } from "./_provider.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const st = extractBearerOrParamToken(request);
  const auth = await verifyActiveSessionWithDb(env, st);
  if (!auth || !auth.account) {
    return jsonResponse({ error: "Sesiune activă necesară pentru redare" }, 403);
  }

  const type = (url.searchParams.get("type") || "movie").toLowerCase() === "series" ? "series" : "movie";
  const tmdbId = (url.searchParams.get("tmdbId") || url.searchParams.get("id") || "").trim().replace(/^(movie:|series:)/, "");
  let imdbId = (url.searchParams.get("imdbId") || "").trim();
  const season = Number(url.searchParams.get("season") || 1);
  const episode = Number(url.searchParams.get("episode") || 1);

  if (!tmdbId || !/^\d+$/.test(tmdbId)) {
    return jsonResponse({ error: "Parametru tmdbId invalid" }, 400);
  }

  try {
    const origin = url.origin;
    if (!imdbId || !imdbId.startsWith("tt")) {
      const ext = await tmdbGet(`/${type === "series" ? "tv" : "movie"}/${tmdbId}/external_ids`, env).catch(() => null);
      if (ext && ext.imdb_id) imdbId = ext.imdb_id;
    }

    const [vixRes, buzzRes, subsRes, introRes] = await Promise.allSettled([
      resolveVixSrcSources({ type, tmdbId, origin, sessionToken: st, season, episode }),
      resolveVidSrcBuzzSources({ type, tmdbId, origin, sessionToken: st, season, episode }),
      fetchOpenSubtitles({ imdbId, type, season, episode, origin, sessionToken: st }),
      fetchTheIntroDb({ tmdbId, type, season, episode }),
    ]);

    const vixSources = vixRes.status === "fulfilled" ? vixRes.value : [];
    const buzzSources = buzzRes.status === "fulfilled" ? buzzRes.value : [];
    const sources = [...vixSources, ...buzzSources];
    const subtitles = subsRes.status === "fulfilled" ? subsRes.value : [];
    const skipSegments = introRes.status === "fulfilled" ? introRes.value : null;

    const isSeries = type === "series";
    const idEnc = encodeURIComponent(tmdbId);
    const epPath = isSeries ? `tv/${idEnc}/${season}/${episode}` : `movie/${idEnc}`;

    const embedDefs = [
      { id: "embed-vixsrc", name: "Server 1 • VixSrc HD", provider: "vixsrc.to", quality: "Auto / 1080p", path: `${epPath}?primaryColor=00e5ff`, base: "https://vixsrc.to/" },
      { id: "embed-cinelite", name: "Server 2 • CineLite Cinema", provider: "embed.cinelite.xyz", quality: "Auto / 4K • Sub RO", path: epPath, base: "https://embed.cinelite.xyz/" },
      { id: "embed-vidlink", name: "Server 3 • VidLink Mirror", provider: "vidlink.pro", quality: "Auto / HD", path: `${epPath}?primaryColor=00e5ff&autoplay=true`, base: "https://vidlink.pro/" },
    ];
    const embedSources = embedDefs.map((e) => ({
      id: e.id,
      name: e.name,
      provider: e.provider,
      quality: e.quality,
      type: "embed",
      embedUrl: `${e.base}${e.path}`,
    }));
    const embedFallbackUrl = embedSources[0].embedUrl;

    return jsonResponse({
      ok: true,
      tmdbId,
      imdbId,
      type,
      season,
      episode,
      sources,
      embedSources,
      subtitles,
      skipSegments,
      embedFallbackUrl,
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Nu s-au putut rezolva sursele" }, 502);
  }
}
