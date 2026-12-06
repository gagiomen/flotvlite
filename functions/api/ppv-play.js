const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function extractM3u8(html) {
  if (!html) return null;
  const m = html.match(/https?:\/\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?/i);
  return m ? m[0].replace(/\\\//g, "/") : null;
}

function extractIframe(html, baseUrl) {
  if (!html) return null;
  const m = html.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  if (!m) return null;
  try {
    return new URL(m[1], baseUrl).toString();
  } catch {
    return m[1];
  }
}

async function resolveStreamUrl(rawUrl, referer) {
  let currentUrl = rawUrl;
  let currentRef = referer || "https://tim-streams.com/";

  for (let hop = 0; hop < 3; hop++) {
    try {
      const resp = await fetch(currentUrl, {
        headers: {
          "User-Agent": UA,
          "Referer": currentRef,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
        },
        redirect: "follow"
      });
      if (!resp.ok) break;
      const html = await resp.text();
      const m3u8 = extractM3u8(html);
      if (m3u8) {
        const u = new URL(currentUrl);
        return {
          url: m3u8,
          isEmbed: false,
          headers: {
            "Referer": currentUrl,
            "Origin": u.origin,
            "User-Agent": UA
          }
        };
      }
      const nextIframe = extractIframe(html, currentUrl);
      if (!nextIframe || nextIframe === currentUrl) break;
      currentRef = currentUrl;
      currentUrl = nextIframe;
    } catch {
      break;
    }
  }

  return {
    url: rawUrl,
    isEmbed: true,
    headers: {
      "Referer": "https://tim-streams.com/",
      "Origin": "https://tim-streams.com",
      "User-Agent": UA
    }
  };
}

export async function onRequestGet(context) {
  const reqUrl = new URL(context.request.url);
  const eventUrl = reqUrl.searchParams.get("url") || "";
  if (!eventUrl) {
    return new Response(JSON.stringify({ streams: [], error: "Missing url" }), {
      status: 400,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
    });
  }

  const cache = caches.default;
  const cacheKey = new Request(context.request.url, { method: "GET" });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    const slug = eventUrl.replace(/^https?:\/\/[^/]+\/watch\//i, "").replace(/\/+$/, "");
    let rawStreams = [];

    // Try /api/watch/<slug> first
    try {
      const wResp = await fetch("https://tim-streams.com/api/watch/" + encodeURIComponent(slug), {
        headers: { "User-Agent": UA, "Referer": "https://tim-streams.com/" }
      });
      if (wResp.ok) {
        const wData = await wResp.json();
        if (Array.isArray(wData.streams)) rawStreams = wData.streams;
        else if (wData.event && Array.isArray(wData.event.streams)) rawStreams = wData.event.streams;
      }
    } catch {}

    // Fallback to /api/live-upcoming
    if (rawStreams.length === 0) {
      const lResp = await fetch("https://tim-streams.com/api/live-upcoming", {
        headers: { "User-Agent": UA, "Referer": "https://tim-streams.com/" }
      });
      if (lResp.ok) {
        const lData = await lResp.json();
        const found = (lData.events || []).find(e => e.url === slug);
        if (found && Array.isArray(found.streams)) rawStreams = found.streams;
      }
    }

    const freeStreams = rawStreams.filter(s => s && s.url && !s.vip).slice(0, 4);
    const resolved = await Promise.all(
      freeStreams.map(async (s, idx) => {
        const r = await resolveStreamUrl(s.url, "https://tim-streams.com/");
        return {
          name: s.name || ("Server " + (idx + 1) + " (HD)"),
          url: r.url,
          isEmbed: r.isEmbed,
          headers: r.headers
        };
      })
    );

    const out = new Response(JSON.stringify({ streams: resolved }), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=20",
        "Access-Control-Allow-Origin": "*"
      }
    });
    context.waitUntil(cache.put(cacheKey, out.clone()));
    return out;
  } catch (err) {
    return new Response(JSON.stringify({ streams: [], error: String(err) }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
    });
  }
}
