import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 540,
      versionName: "5.4.0-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Catalog A2+B2 (Hero rotativ, Top IMDb, Colecții, Titluri Similare, Skip Intro TheIntroDB), D-Pad Stânga curat TV Live & D-Pad Dreapta Hub Central cu Dispozitive (max 5), Dublu BACK din Filme, PIN Parental 18+ sincronizat Cloud (0000), Audio EN / Sub RO->EN și Auto-Next cu verificare prezență.",
    },
    mobile: {
      versionCode: 541,
      versionName: "5.4.1-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Player Filme & Seriale: buton Fullscreen (auto orizontal 16:9), buton Back (← Înapoi) în bara de sus, plus catalog A2+B2 & Auto-Next.",
    },
    web: {
      versionName: "5.4.0-Web",
    },
    updated_at: "2026-12-04",
  });
}
