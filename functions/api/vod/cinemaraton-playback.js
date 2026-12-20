import { extractBearerOrParamToken, handleOptions, jsonResponse, verifyActiveSessionWithDb } from "../_shared.js";

const CM_API = "https://api.dejacast.com/api/v2";
const CM_PLAYER = "https://app.dejacast.com/player/LG3s0xgr";

let cachedAuth = {
  accessToken: "",
  expiresAt: 0,
  sessionId: "",
  profileId: "",
};

function cmHeaders(extra = {}) {
  return {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/json;charset=UTF-8",
    "X-Platform-Slug": "cinemaraton",
    "X-Device-Language": "ro",
    "X-Device-OS": "web",
    "X-App-Version": "1",
    Origin: "https://www.cinemaratonplay.ro",
    Referer: "https://www.cinemaratonplay.ro/",
    "User-Agent": "Mozilla/5.0",
    ...extra,
  };
}

async function ensureCmAuth(env, forceRelogin = false) {
  const now = Date.now();
  if (!forceRelogin && cachedAuth.accessToken && now + 60000 < cachedAuth.expiresAt && cachedAuth.profileId) {
    return cachedAuth;
  }

  if (!cachedAuth.sessionId) {
    try {
      const pr = await fetch(`${CM_API}/platform`, { headers: cmHeaders() });
      if (pr.ok) {
        const pd = await pr.json();
        if (pd && pd.session_id) cachedAuth.sessionId = String(pd.session_id);
      }
    } catch {}
    if (!cachedAuth.sessionId) cachedAuth.sessionId = crypto.randomUUID();
  }

  const email = String((env && env.CINEMARATON_EMAIL) || "").trim();
  const password = String((env && env.CINEMARATON_PASSWORD) || "");
  if (!email || !password) {
    throw new Error("MISSING_CINEMARATON_CREDENTIALS");
  }

  const authRes = await fetch(`${CM_API}/customer/auth`, {
    method: "POST",
    headers: cmHeaders({ "X-Session-ID": cachedAuth.sessionId }),
    body: JSON.stringify({ email, password }),
  });
  if (!authRes.ok) {
    throw new Error(`Cinemaraton auth failed (${authRes.status})`);
  }
  const authData = await authRes.json();
  cachedAuth.accessToken = authData.access_token || "";
  cachedAuth.expiresAt = now + Number(authData.expires_in || 2592000) * 1000;

  if (!cachedAuth.profileId && cachedAuth.accessToken) {
    const custRes = await fetch(`${CM_API}/customer`, {
      headers: cmHeaders({
        Authorization: `Bearer ${cachedAuth.accessToken}`,
        "X-Session-ID": cachedAuth.sessionId,
      }),
    });
    if (custRes.ok) {
      const custData = await custRes.json();
      const firstProf = Array.isArray(custData.profile) && custData.profile[0];
      if (firstProf && firstProf.id) {
        cachedAuth.profileId = String(firstProf.id);
      }
    }
  }
  return cachedAuth;
}

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const st = extractBearerOrParamToken(request);
  const session = await verifyActiveSessionWithDb(env, st);
  if (!session) {
    return jsonResponse({ error: "Sesiune expirată sau invalidă" }, 403);
  }

  const uuid = (url.searchParams.get("uuid") || "").trim();
  if (!uuid || !/^[A-Za-z0-9_-]{4,40}$/.test(uuid)) {
    return jsonResponse({ error: "Parametru uuid invalid" }, 400);
  }

  if (!env || !env.CINEMARATON_EMAIL || !env.CINEMARATON_PASSWORD) {
    return jsonResponse(
      { error: "Serviciu Cinemaraton neconfigurat pe server (lipsesc secretele CINEMARATON_EMAIL / CINEMARATON_PASSWORD)" },
      503
    );
  }

  try {
    let auth = await ensureCmAuth(env, false);
    let pbRes = await fetch(`${CM_API}/videos/${encodeURIComponent(uuid)}/playback`, {
      headers: cmHeaders({
        Authorization: `Bearer ${auth.accessToken}`,
        "X-Session-ID": auth.sessionId,
        "X-Profile-ID": auth.profileId,
      }),
    });

    if (pbRes.status === 401) {
      auth = await ensureCmAuth(env, true);
      pbRes = await fetch(`${CM_API}/videos/${encodeURIComponent(uuid)}/playback`, {
        headers: cmHeaders({
          Authorization: `Bearer ${auth.accessToken}`,
          "X-Session-ID": auth.sessionId,
          "X-Profile-ID": auth.profileId,
        }),
      });
    }

    const pbJson = await pbRes.json().catch(() => ({}));
    if (!pbRes.ok || !pbJson.data) {
      return jsonResponse(
        { error: pbJson.error || "Flux video indisponibil", error_code: pbJson.error_code || "" },
        pbRes.status || 403
      );
    }

    let finalUrl = String(pbJson.data || "");
    if (!finalUrl.startsWith("http://") && !finalUrl.startsWith("https://")) {
      const pjsUrl = `${CM_PLAYER}/v${encodeURIComponent(uuid)}.js?playbackURL=${encodeURIComponent(finalUrl)}&output=json`;
      const pRes = await fetch(pjsUrl, {
        headers: { "User-Agent": "Mozilla/5.0", Referer: "https://www.cinemaratonplay.ro/" },
      });
      if (pRes.ok) {
        const pj = await pRes.json().catch(() => null);
        if (pj && !pj.error && pj.attributes && pj.attributes["data-playurl"]) {
          finalUrl = pj.attributes["data-playurl"];
        }
      }
    }

    if (!finalUrl.startsWith("http")) {
      return jsonResponse({ error: "Nu s-a putut rezolva URL-ul video" }, 502);
    }

    return jsonResponse({ ok: true, stream_url: finalUrl });
  } catch (err) {
    return jsonResponse({ error: err.message || "Eroare rezolvare Cinemaraton Play" }, 500);
  }
}
