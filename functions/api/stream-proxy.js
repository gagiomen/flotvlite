import { handleOptions } from "./_shared.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequest() {
  return new Response("Stream proxy disabled: use Flo Lite Android TV / Android Mobile apps.", {
    status: 410,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
      "Access-Control-Allow-Origin": "https://flotvlite.pages.dev",
    },
  });
}
