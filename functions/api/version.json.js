import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 532,
      versionName: "5.3.2-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Reparat redarea HLS în Filme & Seriale (HlsMediaSource + MIME M3U8, rezolvare directă prioritară + backup proxy, timeout failover mărit la 15s).",
    },
    mobile: {
      versionCode: 532,
      versionName: "5.3.2-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Reparat redarea HLS în Filme & Seriale (HlsMediaSource + MIME M3U8, timeout failover 15s).",
    },
    web: {
      versionName: "5.3.2-Web",
    },
    updated_at: "2026-12-04",
  });
}
