const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function mapSport(genreId, name) {
  const n = (name || "").toLowerCase();
  if (n.includes("ufc") || n.includes("mma") || n.includes("bellator") || n.includes("pfl")) return "MMA / UFC";
  if (n.includes("box") || n.includes("boxing") || n.includes("fight")) return "Box";
  if (n.includes("f1") || n.includes("formula") || n.includes("motogp") || n.includes("nascar") || n.includes("rally") || n.includes("racing")) return "Motor";
  if (n.includes("nba") || n.includes("euroleague") || n.includes("basket")) return "Baschet";
  if (n.includes("atp") || n.includes("wta") || n.includes("tennis")) return "Tenis";
  switch (Number(genreId)) {
    case 1: return "Fotbal";
    case 2: return "Motor";
    case 3: return "MMA / Box";
    case 4: return "Baschet";
    case 5: return "Tenis";
    default: return "Sport PPV";
  }
}

function defaultPoster(sport) {
  switch (sport) {
    case "Fotbal": return "https://tim-streams.com/img/football.png";
    case "MMA / UFC":
    case "Box":
    case "MMA / Box": return "https://tim-streams.com/img/ufc.png";
    case "Motor": return "https://tim-streams.com/img/f1.png";
    default: return "https://tim-streams.com/favicon.ico";
  }
}

function toIsoUtc(timeStr) {
  if (!timeStr) return new Date().toISOString();
  // tim-streams returns e.g. "2026-12-06T11:30" (UTC-5 / EST or UTC)
  if (/Z$|[+-]\d{2}:\d{2}$/.test(timeStr)) return new Date(timeStr).toISOString();
  return new Date(timeStr + "Z").toISOString();
}

export async function onRequestGet(context) {
  const cache = caches.default;
  const cacheKey = new Request(context.request.url, { method: "GET" });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    let resp = await fetch("https://tim-streams.com/api/live-upcoming", {
      headers: {
        "User-Agent": UA,
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": "https://tim-streams.com/"
      },
      redirect: "follow"
    });

    if (!resp.ok) {
      resp = await fetch("https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent("https://tim-streams.com/api/live-upcoming"), {
        headers: { "User-Agent": UA }
      });
    }

    if (!resp.ok) {
      return new Response(JSON.stringify({ visible: false, error: "Upstream " + resp.status, events: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
      });
    }

    const data = await resp.json();
    const rawEvents = Array.isArray(data.events) ? data.events : [];
    const nowMs = Date.now();

    const events = rawEvents
      .filter(ev => ev && ev.name && ev.url)
      .map(ev => {
        const sport = mapSport(ev.genre, ev.name);
        const startIso = toIsoUtc(ev.time);
        const startMs = Date.parse(startIso) || nowMs;
        const diffMin = (nowMs - startMs) / 60000;
        // LIVE if started or starts in < 15 min, and not older than 3.5 hours (210 min)
        const isLive = diffMin >= -15 && diffMin <= 210;
        const poster = ev.logo
          ? (ev.logo.startsWith("http") ? ev.logo : "https://tim-streams.com" + (ev.logo.startsWith("/") ? "" : "/") + ev.logo)
          : defaultPoster(sport);

        return {
          id: ev.url,
          title: ev.name,
          sport,
          league: sport,
          startTime: startIso,
          status: isLive ? "LIVE" : "UPCOMING",
          eventUrl: "https://tim-streams.com/watch/" + ev.url,
          poster,
          streamsCount: Array.isArray(ev.streams) ? ev.streams.filter(s => !s.vip).length : 0
        };
      });

    const body = JSON.stringify({
      visible: events.length > 0,
      updatedAt: new Date().toISOString(),
      events
    });

    const out = new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=60",
        "Access-Control-Allow-Origin": "*"
      }
    });
    if (events.length > 0) {
      context.waitUntil(cache.put(cacheKey, out.clone()));
    }
    return out;
  } catch (err) {
    return new Response(JSON.stringify({ visible: false, error: String(err), events: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
    });
  }
}
