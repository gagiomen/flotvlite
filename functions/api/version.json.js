import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 510,
      versionName: "5.1.0-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Pachet Family 5 dispozitive + Cloud Sync, prețuri în LEI (Solo 19 lei / Family 29 lei), interfață gate & navigare D-pad optimizată.",
    },
    mobile: {
      versionCode: 507,
      versionName: "5.0.7-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Pachet Family 5 dispozitive + Cloud Sync, prețuri în LEI (Solo 19 lei / Family 29 lei) și alerte dispozitive actualizate.",
    },
    web: {
      versionName: "5.1.0-Web",
    },
    updated_at: "2026-12-04",
  });
}
