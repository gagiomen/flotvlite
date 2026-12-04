import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 531,
      versionName: "5.3.1-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Rezolvat failover-ul surselor Filme & Seriale (multi-provider VixSrc + VidSrc.buzz + rezolvare directă pe dispozitiv și filtrare titluri nelansate).",
    },
    mobile: {
      versionCode: 531,
      versionName: "5.3.1-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Rezolvat failover-ul surselor Filme & Seriale (multi-provider + rezolvare directă pe dispozitiv).",
    },
    web: {
      versionName: "5.3.1-Web",
    },
    updated_at: "2026-12-04",
  });
}
