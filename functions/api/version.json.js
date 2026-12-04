import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 507,
      versionName: "5.0.7-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Categorie nouă Religioase, zeci de canale upgradate la 1080p FHD, curățare catalog.",
    },
    mobile: {
      versionCode: 504,
      versionName: "5.0.4-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Categorie nouă Religioase, zeci de canale upgradate la 1080p FHD, curățare catalog.",
    },
    web: {
      versionName: "5.0.5-Web",
    },
    updated_at: "2026-12-04",
  });
}
