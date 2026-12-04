import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 520,
      versionName: "5.2.0-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Arhitectură modulară cu secțiune nouă Filme & Seriale (Apple Glassmorphism), contrast D-Pad ridicat, sidebar și OSD optimizate.",
    },
    mobile: {
      versionCode: 520,
      versionName: "5.2.0-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Navigare separată pe 4 piloni (TV Live, Filme & Seriale, Hub-uri Video, Radio) și interfață modernizată.",
    },
    web: {
      versionName: "5.2.0-Web",
    },
    updated_at: "2026-12-04",
  });
}
