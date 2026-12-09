import {
  DAY_MS,
  claimAndroidTrialIfEligible,
  ensureAuthAndTrialSchema,
  ensureDeviceSlotForAccount,
  extractBearerOrParamToken,
  extractDeviceFingerprint,
  extractHardwareInfo,
  formatTvLinkCode,
  generateTvLinkCode,
  getClientIp,
  handleOptions,
  isAndroidClientRequest,
  jsonResponse,
  signAccountSessionToken,
  upsertHardwareLock,
  verifySessionToken,
} from "../_shared.js";
import { buildPublicAccountObj } from "./register.js";

export async function onRequestOptions() {
  return handleOptions();
}

function normalizeLinkCode(raw) {
  return String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);
  await ensureAuthAndTrialSchema(env.DB);

  const url = new URL(request.url);
  const code = normalizeLinkCode(url.searchParams.get("code") || "");
  const deviceId = String(url.searchParams.get("device_id") || "").trim();
  if (!code || !deviceId) return jsonResponse({ error: "code și device_id sunt obligatorii" }, 400);

  const row = await env.DB.prepare("SELECT * FROM tv_link_codes WHERE code = ?").bind(code).first();
  if (!row) return jsonResponse({ status: "expired", error: "Cod negăsit" }, 404);

  const now = Date.now();
  if (Number(row.expires_at) < now) {
    return jsonResponse({ status: "expired" });
  }
  if (row.device_id !== deviceId) {
    return jsonResponse({ error: "device_id nu corespunde codului" }, 403);
  }
  if (row.status !== "linked" || !row.account_id) {
    return jsonResponse({ status: "pending", expires_at: Number(row.expires_at) });
  }

  let acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(row.account_id).first();
  if (!acc) return jsonResponse({ status: "expired" }, 404);
  if (acc.status === "banned" || acc.status === "suspended") {
    return jsonResponse({ status: "banned", error: "Cont blocat" }, 403);
  }

  const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
  const origin = url.origin;
  const fp = extractDeviceFingerprint(request, {
    device_fingerprint: url.searchParams.get("fp") || "",
  });
  const slot = await ensureDeviceSlotForAccount(env.DB, acc, deviceId, row.device_label || "Android TV", row.client_type || "tv", fp);
  if (!slot.ok) {
    const manageToken = await signAccountSessionToken(secret, {
      accountId: acc.id,
      deviceId: "MANAGE",
      sessionJti: "manage",
      expiresAt: now + 3600000,
    });
    return jsonResponse({
      status: "device_limit",
      error: "DEVICE_LIMIT_REACHED",
      account_code: acc.account_code,
      max_devices: slot.maxDevices,
      devices: slot.devices,
      manage_token: manageToken,
    });
  }

  const hwInfo = await extractHardwareInfo(request, { device_fingerprint: fp });
  if (acc.status === "trial_pending" && (isAndroidClientRequest(request, { client_type: row.client_type || "tv", device_id: deviceId }) || fp.length >= 10)) {
    const claimRes = await claimAndroidTrialIfEligible(env.DB, acc, {
      deviceFingerprint: fp,
      rawIp: getClientIp(request),
      ipHash: hwInfo.ipHash,
      now,
    });
    acc = claimRes.account;
  }
  await upsertHardwareLock(env.DB, acc.id, slot.device.device_id, row.client_type || "tv", hwInfo);

  await env.DB.prepare("UPDATE tv_link_codes SET status = 'consumed' WHERE code = ?").bind(code).run();
  const token = await signAccountSessionToken(secret, {
    accountId: acc.id,
    deviceId: slot.device.device_id,
    sessionJti: slot.device.session_jti,
    expiresAt: now + 30 * DAY_MS,
  });

  return jsonResponse({
    status: "linked",
    ok: true,
    session_token: token,
    account: buildPublicAccountObj(acc, origin, now),
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) return jsonResponse({ error: "D1 database missing" }, 500);
  await ensureAuthAndTrialSchema(env.DB);

  try {
    const body = await request.json();
    const action = String(body.action || "").trim().toLowerCase();
    const now = Date.now();
    const origin = new URL(request.url).origin;

    if (action === "create") {
      const deviceId = String(body.device_id || "").trim().slice(0, 128);
      const deviceLabel = String(body.device_label || "Android TV").trim().slice(0, 80);
      const clientType = String(body.client_type || "tv").trim().toLowerCase();
      if (deviceId.length < 8) return jsonResponse({ error: "device_id invalid" }, 400);

      // Cleanup expired codes periodically
      await env.DB.prepare("DELETE FROM tv_link_codes WHERE expires_at < ?").bind(now - 3600000).run();

      let code = generateTvLinkCode();
      for (let i = 0; i < 8; i++) {
        const dup = await env.DB.prepare("SELECT code FROM tv_link_codes WHERE code = ?").bind(code).first();
        if (!dup) break;
        code = generateTvLinkCode();
      }
      const expiresAt = now + 5 * 60 * 1000;
      await env.DB
        .prepare(
          "INSERT INTO tv_link_codes (code, device_id, device_label, client_type, status, expires_at, created_at) VALUES (?, ?, ?, ?, 'pending', ?, ?)"
        )
        .bind(code, deviceId, deviceLabel, clientType, expiresAt, now)
        .run();

      const displayCode = formatTvLinkCode(code);
      return jsonResponse({
        ok: true,
        code: displayCode,
        raw_code: code,
        link_url: `${origin}/link?code=${encodeURIComponent(displayCode)}`,
        expires_at: expiresAt,
      });
    }

    if (action === "confirm") {
      const token = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
      const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";
      const verified = await verifySessionToken(secret, token);
      if (!verified) {
        return jsonResponse({ error: "Autentifică-te mai întâi în contul tău pe acest dispozitiv." }, 401);
      }
      const acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(verified.accountId).first();
      if (!acc) return jsonResponse({ error: "Cont negăsit" }, 404);
      if (acc.status === "banned") return jsonResponse({ error: "Cont blocat" }, 403);

      const code = normalizeLinkCode(body.code || "");
      if (!code || code.length < 4) return jsonResponse({ error: "Introdu codul scurt afișat pe TV (ex: FLO-842)." }, 400);

      const row = await env.DB.prepare("SELECT * FROM tv_link_codes WHERE code = ?").bind(code).first();
      if (!row || Number(row.expires_at) < now) {
        return jsonResponse({ error: "Cod invalid sau expirat. Generează unul nou pe TV." }, 404);
      }

      await env.DB
        .prepare("UPDATE tv_link_codes SET status = 'linked', account_id = ? WHERE code = ?")
        .bind(acc.id, code)
        .run();

      return jsonResponse({
        ok: true,
        account_code: acc.account_code,
        identifier: acc.identifier || acc.account_code,
        device_label: row.device_label,
      });
    }

    return jsonResponse({ error: "Acțiune invalidă" }, 400);
  } catch (err) {
    return jsonResponse({ error: err.message || "TV link error" }, 400);
  }
}
