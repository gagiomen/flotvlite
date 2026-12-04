import { handleOptions, jsonResponse } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return jsonResponse({
    tv: {
      versionCode: 509,
      versionName: "5.0.9-TV",
      apkUrl: `${origin}/FloLite-TV-v5.0.apk`,
      changelog: "Hub VOD nou Cinemaraton Play (98 filme românești) + blocare trial/paywall pe adresă MAC și identificator hardware.",
    },
    mobile: {
      versionCode: 506,
      versionName: "5.0.6-Mobile",
      apkUrl: `${origin}/FloLite-Mobile-v5.0.apk`,
      changelog: "Hub VOD nou Cinemaraton Play (98 filme românești) + blocare trial/paywall pe adresă MAC și identificator hardware.",
    },
    web: {
      versionName: "5.0.7-Web",
    },
    updated_at: "2026-12-04",
  });
}
