import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 521,
      versionName: "5.2.1-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Meniu nou Setări Aplicație cu verificare manuală update, navigare completă în Secțiunile Principale (Filme & Seriale, Hub-uri Video, Radio) și UI optimizat.",
    },
    mobile: {
      versionCode: 521,
      versionName: "5.2.1-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Navigare separată pe 4 piloni (TV Live, Filme & Seriale, Hub-uri Video, Radio) și interfață modernizată.",
    },
    web: {
      versionName: "5.2.1-Web",
    },
    updated_at: "2026-12-04",
  });
}
