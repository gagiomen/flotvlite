import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 508,
      versionName: "5.0.8-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Versiune dinamică lângă siglă, iconiță distinctă Generaliste, logouri complete/unice, streamuri anonimizate și ordonate după calitate.",
    },
    mobile: {
      versionCode: 505,
      versionName: "5.0.5-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Versiune dinamică lângă siglă, logouri complete/unice, streamuri anonimizate și ordonate după calitate.",
    },
    web: {
      versionName: "5.0.6-Web",
    },
    updated_at: "2026-12-04",
  });
}
