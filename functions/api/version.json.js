import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 530,
      versionName: "5.3.0-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Filme & Seriale end-to-end cu surse cinejoy.pk, subtitrări RO automate, Continue Watching & Lista Mea sincronizate în cloud și Auto-Play Episod Următor.",
    },
    mobile: {
      versionCode: 530,
      versionName: "5.3.0-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Filme & Seriale end-to-end cu player avansat, subtitrări RO, căutare & genuri și Cloud Sync pe contul unificat.",
    },
    web: {
      versionName: "5.3.0-Web",
    },
    updated_at: "2026-12-04",
  });
}
