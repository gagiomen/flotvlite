import { isSafeExternalMediaUrl, verifySessionToken } from "../_shared.js";

function corsHeaders(contentType) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Content-Type": contentType,
    "Cache-Control": "public, max-age=3600",
  };
}

function srtToVtt(srtText) {
  const clean = String(srtText || "")
    .replace(/\uFEFF/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  // Convert SRT timestamps 00:01:23,456 --> 00:01:25,789 to VTT dots
  const body = clean.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  return `WEBVTT\n\n${body}`;
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders("text/plain") });
  }

  const url = new URL(request.url);
  const st = (url.searchParams.get("st") || "").trim();
  const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
  const verified = await verifySessionToken(secret, st);
  if (!verified) {
    return new Response("Forbidden", { status: 403, headers: corsHeaders("text/plain; charset=utf-8") });
  }

  const targetUrl = (url.searchParams.get("url") || "").trim();
  const format = (url.searchParams.get("format") || "vtt").toLowerCase();
  if (!targetUrl || !isSafeExternalMediaUrl(targetUrl)) {
    return new Response("Invalid subtitle URL", { status: 400, headers: corsHeaders("text/plain; charset=utf-8") });
  }

  try {
    const res = await fetch(targetUrl, {
      headers: { "User-Agent": "Mozilla/5.0", Accept: "text/plain, */*" },
      redirect: "follow",
    });
    if (!res.ok) {
      return new Response("Upstream subtitle error", { status: 502, headers: corsHeaders("text/plain; charset=utf-8") });
    }
    const raw = await res.text();
    if (format === "srt") {
      return new Response(raw, { status: 200, headers: corsHeaders("application/x-subrip; charset=utf-8") });
    }
    const vtt = raw.trimStart().startsWith("WEBVTT") ? raw : srtToVtt(raw);
    return new Response(vtt, { status: 200, headers: corsHeaders("text/vtt; charset=utf-8") });
  } catch (err) {
    return new Response(err.message || "Subtitle proxy error", { status: 500, headers: corsHeaders("text/plain; charset=utf-8") });
  }
}
