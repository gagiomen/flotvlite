import { handleOptions, jsonResponse } from "../_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 503,
      versionName: "5.0.3-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Conturi unificate & Cloud Sync, cod TV 6 caractere, trial 48h la prima redare, raportare canal din OSD, actualizare automată.",
    },
    mobile: {
      versionCode: 502,
      versionName: "5.0.2-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Conturi unificate & Cloud Sync (Favorite + Continuă vizionarea VOD), trial 48h la primul Play, raportare canal, actualizare automată.",
    },
    web: {
      versionName: "5.0.3-Web",
    },
    updated_at: "2026-11-29",
  });
}
