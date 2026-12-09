import {
  DAY_MS,
  PLANS,
  buildHwCookieHeader,
  claimAndroidTrialIfEligible,
  computeAccountStatus,
  ensureAuthAndTrialSchema,
  ensureDeviceSlotForAccount,
  extractBearerOrParamToken,
  extractDeviceFingerprint,
  extractHardwareInfo,
  getClientIp,
  handleOptions,
  isAndroidClientRequest,
  jsonResponse,
  recordDeviceTelemetry,
  signAccountSessionToken,
  upsertHardwareLock,
  verifySessionToken,
} from "../_shared.js";
import { buildPublicAccountObj } from "../auth/register.js";
import { normalizePrefs } from "../sync/index.js";

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) missing" }, 500);
  }

  try {
    await ensureAuthAndTrialSchema(env.DB);
    const body = await request.json();
    const deviceId = String(body.device_id || "").trim().slice(0, 128);
    const deviceLabel = String(body.device_label || "Philips Android TV").trim().slice(0, 80);
    const clientType = String(body.client_type || "").trim().toLowerCase();
    const incomingToken = extractBearerOrParamToken(request) || String(body.session_token || "").trim();
    const hwInfo = await extractHardwareInfo(request, body);
    const fp = extractDeviceFingerprint(request, body);
    const isAndroid = isAndroidClientRequest(request, body);

    if (deviceId.length < 8) {
      return jsonResponse({ error: "device_id invalid" }, 400);
    }

    const now = Date.now();
    const origin = new URL(request.url).origin;
    const secret = env.SESSION_SECRET || env.ADMIN_SECRET || "";

    let acc = null;
    let dev = null;
    let revoked = false;

    if (incomingToken) {
      const verified = await verifySessionToken(secret, incomingToken);
      if (verified) {
        acc = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(verified.accountId).first();
        if (acc) {
          dev = await env.DB
            .prepare("SELECT * FROM account_devices WHERE account_id = ? AND device_id = ?")
            .bind(acc.id, deviceId)
            .first();
          if (!dev && fp.length >= 10) {
            dev = await env.DB
              .prepare("SELECT * FROM account_devices WHERE account_id = ? AND device_fingerprint = ?")
              .bind(acc.id, fp)
              .first();
          }
          if (!dev || (verified.sessionJti && dev.session_jti !== verified.sessionJti)) {
            revoked = true;
          }
        }
      }
    }

    if (revoked) {
      return jsonResponse({
        authenticated: false,
        requireAuth: true,
        licensed: false,
        locked: true,
        revoked: true,
        status: "device_revoked",
        error: "Acest dispozitiv a fost deconectat din cont. Autentifică-te din nou.",
        pay_url: `${origin}/pay`,
        channels: [],
      });
    }

    if (!acc) {
      // Never auto-allocate #FLOxxxx or write guest records for unauthenticated visitors
      return jsonResponse({
        ok: false,
        authenticated: false,
        requireAuth: true,
        licensed: false,
        locked: true,
        status: "auth_required",
        server_time: now,
        price_ron: PLANS.family.priceRon,
        price_eur: PLANS.family.priceEur,
        plans: PLANS,
        pay_url: `${origin}/pay`,
        channels: [],
      }, 200);
    }

    if (!dev) {
      const slot = await ensureDeviceSlotForAccount(env.DB, acc, deviceId, deviceLabel, clientType, fp);
      if (!slot.ok) {
        const manageToken = await signAccountSessionToken(secret, {
          accountId: acc.id,
          deviceId: "MANAGE",
          sessionJti: "manage",
          expiresAt: now + 3600000,
        });
        return jsonResponse(
          {
            authenticated: true,
            requireAuth: false,
            licensed: false,
            locked: true,
            error: "DEVICE_LIMIT_REACHED",
            message: `Ai atins limita de ${slot.maxDevices} dispozitiv(e) active simultan.`,
            account_code: acc.account_code,
            plan: acc.plan,
            max_devices: slot.maxDevices,
            devices: slot.devices,
            manage_token: manageToken,
            channels: [],
          },
          409,
          buildHwCookieHeader(hwInfo.hardwareFp)
        );
      }
      dev = slot.device;
      await upsertHardwareLock(env.DB, acc.id, deviceId, clientType || "tv", hwInfo);
    } else {
      await env.DB
        .prepare("UPDATE account_devices SET device_id = ?, device_label = ?, device_fingerprint = COALESCE(device_fingerprint, ?), last_seen_at = ? WHERE id = ?")
        .bind(deviceId, deviceLabel, fp || null, now, dev.id)
        .run();
      await env.DB.prepare("UPDATE accounts SET last_seen_at = ? WHERE id = ?").bind(now, acc.id).run();
      await upsertHardwareLock(env.DB, acc.id, deviceId, clientType || dev.client_type || "tv", hwInfo);
    }

    if (acc.status === "trial_pending" && isAndroid && fp.length >= 10) {
      const claimRes = await claimAndroidTrialIfEligible(env.DB, acc, {
        deviceFingerprint: fp,
        rawIp: getClientIp(request),
        ipHash: hwInfo.ipHash,
        now,
      });
      acc = claimRes.account;
    }

    if (!dev) {
      return jsonResponse({
        authenticated: false,
        requireAuth: true,
        licensed: false,
        locked: true,
        error: "Dispozitivul nu a putut fi asociat contului.",
        channels: [],
      }, 403, buildHwCookieHeader(hwInfo.hardwareFp));
    }

    const st = computeAccountStatus(acc, now);
    const accPub = buildPublicAccountObj(acc, origin, now);

    await recordDeviceTelemetry(env, request, {
      accountId: acc.id,
      deviceId: dev.device_id || deviceId,
      platform: dev.client_type || clientType,
      deviceModel: deviceLabel,
      defaultStream: "În meniu",
      body,
      now,
    });

    if (!st.playable) {
      return jsonResponse({
        ...accPub,
        authenticated: true,
        requireAuth: false,
        licensed: false,
        locked: true,
        pairing_code: acc.account_code,
        server_time: now,
        price_ron: PLANS.family.priceRon,
        price_eur: PLANS.family.priceEur,
        plans: PLANS,
        channels: [],
      }, 200, buildHwCookieHeader(hwInfo.hardwareFp));
    }

    const row = await env.DB.prepare("SELECT payload_json, version FROM stream_catalog WHERE id = 'main'").first();
    let channels = [];
    let catalogVersion = 0;
    if (row && row.payload_json) {
      try {
        channels = JSON.parse(row.payload_json);
        catalogVersion = Number(row.version || 1);
      } catch {
        channels = [];
      }
    }

    try {
      await env.DB.prepare("ALTER TABLE cloud_sync ADD COLUMN watchlist_json TEXT NOT NULL DEFAULT '[]'").run();
    } catch {}
    try {
      await env.DB.prepare("ALTER TABLE cloud_sync ADD COLUMN prefs_json TEXT NOT NULL DEFAULT '{}'").run();
    } catch {}
    const syncRow = await env.DB
      .prepare("SELECT favorites_json, vod_progress_json, watchlist_json, prefs_json, updated_at FROM cloud_sync WHERE account_id = ?")
      .bind(acc.id)
      .first();
    let favorites = [];
    let vodProgress = [];
    let watchlist = [];
    let prefs = normalizePrefs({});
    let syncUpdatedAt = syncRow ? Number(syncRow.updated_at || 0) : 0;
    try {
      if (syncRow && syncRow.favorites_json) favorites = JSON.parse(syncRow.favorites_json);
    } catch {}
    try {
      if (syncRow && syncRow.vod_progress_json) vodProgress = JSON.parse(syncRow.vod_progress_json);
    } catch {}
    try {
      if (syncRow && syncRow.watchlist_json) watchlist = JSON.parse(syncRow.watchlist_json);
    } catch {}
    try {
      if (syncRow && syncRow.prefs_json) {
        prefs = normalizePrefs(JSON.parse(syncRow.prefs_json));
      }
    } catch {}

    const sessionToken = await signAccountSessionToken(secret, {
      accountId: acc.id,
      deviceId: dev.device_id,
      sessionJti: dev.session_jti,
      expiresAt: now + 30 * DAY_MS,
    });

    return jsonResponse({
      ...accPub,
      authenticated: true,
      requireAuth: false,
      licensed: true,
      locked: false,
      pairing_code: acc.account_code,
      server_time: now,
      price_ron: PLANS.family.priceRon,
      price_eur: PLANS.family.priceEur,
      plans: PLANS,
      catalog_version: catalogVersion,
      session_token: sessionToken,
      sync_updated_at: syncUpdatedAt,
      favorites,
      vod_progress: vodProgress,
      watchlist,
      prefs,
      channels,
    }, 200, buildHwCookieHeader(hwInfo.hardwareFp));
  } catch (err) {
    return jsonResponse({ error: err.message || "Bootstrap error" }, 400);
  }
}
