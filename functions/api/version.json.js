import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 533,
      versionName: "5.3.3-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Unificat Filme & Seriale cu playerul din Hub-uri Video (Aspect Ratio, Server & Audio, Subtitrări + Sync, Stats), reparat blocarea la Reluare și afișare completă în Continuă vizionarea.",
    },
    mobile: {
      versionCode: 533,
      versionName: "5.3.3-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Reparat blocarea la Reluare, adăugat buton Aspect în player și afișare completă în Continuă vizionarea.",
    },
    web: {
      versionName: "5.3.3-Web",
    },
    updated_at: "2026-12-04",
  });
}
