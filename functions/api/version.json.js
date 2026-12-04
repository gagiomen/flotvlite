import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 505,
      versionName: "5.0.5-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Eliminare surse tvron nefuncționale, sortare stream-uri după calitate, surse noi verificate.",
    },
    mobile: {
      versionCode: 503,
      versionName: "5.0.3-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Eliminare surse tvron nefuncționale, sortare stream-uri după calitate, surse noi verificate.",
    },
    web: {
      versionName: "5.0.4-Web",
    },
    updated_at: "2026-12-04",
  });
}
