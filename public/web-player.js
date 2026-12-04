document.addEventListener('error', (ev) => {
  const el = ev.target;
  if (el && el.tagName === 'IMG' && !el.dataset.fbApplied) {
    el.dataset.fbApplied = '1';
    if (el.classList && (el.classList.contains('vod-card-thumb') || el.classList.contains('vod-detail-poster'))) {
      el.src = el.dataset.vodType === 'cinepub'
        ? '/logos/cinepub.png'
        : (el.dataset.vodType === 'cinemaraton' ? '/logos/cinemaratonplay.png' : '/logos/cartoonix.png');
    } else if (state.currentMode === 'radio') {
      el.src = '/logos/Radio939.png';
    } else {
      el.src = '/logos/acasa4k.png';
    }
  }
}, true);

let cachedWebHwFp = localStorage.getItem('flolite_web_hw_fp') || '';

function readCookieVal(name) {
  const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : '';
}

function writeCookieVal(name, val) {
  try {
    document.cookie = `${name}=${encodeURIComponent(val)}; Path=/; Max-Age=31536000; SameSite=Lax`;
  } catch {}
}

async function computeWebHardwareFp() {
  if (cachedWebHwFp && cachedWebHwFp.startsWith('WEBFP-') && cachedWebHwFp.length >= 20) {
    return cachedWebHwFp;
  }
  const cookieFp = readCookieVal('flolite_web_hw_fp');
  if (cookieFp && cookieFp.startsWith('WEBFP-') && cookieFp.length >= 20) {
    cachedWebHwFp = cookieFp;
    localStorage.setItem('flolite_web_hw_fp', cookieFp);
    return cookieFp;
  }

  let glInfo = '';
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        glInfo = `${gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)}|${gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)}`;
      } else {
        glInfo = `${gl.getParameter(gl.VENDOR)}|${gl.getParameter(gl.RENDERER)}`;
      }
    }
  } catch {}

  let canvasSig = '';
  try {
    const c = document.createElement('canvas');
    c.width = 220;
    c.height = 44;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.textBaseline = 'top';
      ctx.font = '14px Arial';
      ctx.fillStyle = '#069';
      ctx.fillRect(10, 4, 80, 20);
      ctx.fillStyle = '#f60';
      ctx.fillText('FloLite-HW-FP-5.0', 4, 12);
      canvasSig = c.toDataURL().slice(-64);
    }
  } catch {}

  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {}
  const raw = [
    navigator.platform || '',
    navigator.hardwareConcurrency || 0,
    navigator.deviceMemory || 0,
    navigator.maxTouchPoints || 0,
    screen.width || 0,
    screen.height || 0,
    screen.colorDepth || 0,
    Math.round((window.devicePixelRatio || 1) * 100),
    tz,
    glInfo,
    canvasSig,
  ].join('||');

  try {
    const dig = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    const hex = Array.from(new Uint8Array(dig), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    cachedWebHwFp = 'WEBFP-' + hex.slice(0, 24);
  } catch {
    let h = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    cachedWebHwFp = 'WEBFP-' + (h >>> 0).toString(16).toUpperCase().padStart(8, '0') + '00000000';
  }
  localStorage.setItem('flolite_web_hw_fp', cachedWebHwFp);
  writeCookieVal('flolite_web_hw_fp', cachedWebHwFp);
  return cachedWebHwFp;
}

function getOrCreateWebDeviceId() {
  let id = localStorage.getItem('flolite_web_device_id') || readCookieVal('flolite_web_device_id');
  if (!id || id.length < 12) {
    const arr = new Uint8Array(8);
    crypto.getRandomValues(arr);
    id = 'WEB-' + Array.from(arr, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  localStorage.setItem('flolite_web_device_id', id);
  writeCookieVal('flolite_web_device_id', id);
  return id;
}

function getWebDeviceLabel() {
  const ua = navigator.userAgent || '';
  if (ua.includes('Android')) return 'Web Browser Android';
  if (ua.includes('Windows')) return 'Browser Windows';
  if (ua.includes('Mac')) return 'Browser Mac';
  if (ua.includes('Linux')) return 'Browser Linux';
  return 'Web Browser';
}

let webLicensePollTimer = null;
let currentBootSessionToken = localStorage.getItem('flolite_session_token') || '';
let currentLicenseInfo = null;
let webAuthMode = 'login';
let vodProgressTimer = null;

function stopWebLicensePoller() {
  if (webLicensePollTimer) {
    clearInterval(webLicensePollTimer);
    webLicensePollTimer = null;
  }
}

function getVodProgressList() {
  try {
    return JSON.parse(localStorage.getItem('flolite_vod_progress') || '[]') || [];
  } catch {
    return [];
  }
}

function saveVodProgressLocalAndCloud(item) {
  if (!item || !item.title) return;
  let list = getVodProgressList().filter(
    (x) => !(x.catalog === item.catalog && (x.id === item.id || x.title === item.title) && Number(x.episodeNumber || 1) === Number(item.episodeNumber || 1))
  );
  list.unshift({ ...item, timestamp: item.timestamp || Date.now() });
  list = list.slice(0, 30);
  localStorage.setItem('flolite_vod_progress', JSON.stringify(list));
  renderVodContinueWatching();
  if (currentBootSessionToken) {
    fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentBootSessionToken}` },
      body: JSON.stringify({ vod_progress: list }),
    }).catch(() => {});
  }
}

function pushFavoritesToCloud(favs) {
  if (!currentBootSessionToken) return;
  fetch('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentBootSessionToken}` },
    body: JSON.stringify({ favorites: favs, replace_favorites: true }),
  }).catch(() => {});
}

function hydrateCloudFavorites(cloudFavs) {
  if (!Array.isArray(cloudFavs) || !cloudFavs.length) return;
  const resolvedIds = [];
  const seen = new Set();
  for (const key of cloudFavs) {
    const k = String(key || '').trim();
    if (!k) continue;
    const found = (state.channels || []).find((c) => c.id === k || c.name === k);
    const idToStore = found ? found.id : k;
    if (!seen.has(idToStore)) {
      seen.add(idToStore);
      resolvedIds.push(idToStore);
    }
  }
  const localFavs = getFavorites();
  const merged = [...resolvedIds];
  for (const lf of localFavs) {
    if (!seen.has(lf)) {
      seen.add(lf);
      merged.push(lf);
    }
  }
  localStorage.setItem('flolite_favorites', JSON.stringify(merged));
}

function formatRemainingText(lic) {
  if (!lic) return '--';
  if (lic.status === 'trial_pending') return 'Trial 48h (la primul Play)';
  if (lic.status === 'trial') return `Trial activ: ${lic.hours_left ?? 48}h ${lic.mins_left ?? 0}m`;
  if (lic.licensed) {
    const planLbl = lic.plan === 'solo' ? 'Solo' : (lic.plan === 'founding' ? 'Founding' : 'Family');
    const expStr = lic.expires_at ? new Date(lic.expires_at).toLocaleDateString('ro-RO') : '';
    return `Abonament ${planLbl} activ până la ${expStr}`;
  }
  return lic.status === 'banned' ? 'Cont blocat' : 'Expirat';
}

function updateLicenseHeaderUI(lic) {
  currentLicenseInfo = lic;
  const btn = document.getElementById('btn-license-status');
  const txt = document.getElementById('lic-pill-text');
  const badge = document.getElementById('lic-pill-badge');
  if (!btn || !txt || !lic) return;
  const code = lic.account_code || lic.pairing_code || '--';
  localStorage.setItem('flolite_account_code', code);
  if (lic.identifier) localStorage.setItem('flolite_account_ident', lic.identifier);

  if (badge) badge.className = 'lic-plan-badge';
  if (lic.licensed) {
    btn.classList.remove('expired');
    if (lic.status === 'trial_pending' || lic.status === 'trial') {
      if (badge) { badge.textContent = 'Trial'; badge.classList.add('trial'); }
      txt.textContent = lic.status === 'trial_pending'
        ? `#${code}`
        : `${lic.hours_left}h ${lic.mins_left}m`;
    } else {
      const isSolo = lic.plan === 'solo';
      if (badge) { badge.textContent = isSolo ? 'Solo' : 'Family'; badge.classList.add(isSolo ? 'solo' : 'family'); }
      txt.textContent = `${lic.days_left}z • #${code}`;
    }
  } else {
    btn.classList.add('expired');
    if (badge) { badge.textContent = 'Expirat'; badge.classList.add('expired'); }
    txt.textContent = `#${code}`;
  }
}

function syncWebAuthTabUI(lic) {
  const form = document.getElementById('web-auth-form');
  const loggedBar = document.getElementById('web-auth-logged-bar');
  const devPanel = document.getElementById('web-devices-panel');
  const loggedSum = document.getElementById('web-logged-summary');
  const tabLogin = document.getElementById('web-tab-login');
  const tabReg = document.getElementById('web-tab-register');
  const tabDev = document.getElementById('web-tab-devices');
  const btnSub = document.getElementById('btn-web-auth-submit');

  if (tabLogin) tabLogin.classList.toggle('active', webAuthMode === 'login');
  if (tabReg) tabReg.classList.toggle('active', webAuthMode === 'register');
  if (tabDev) tabDev.classList.toggle('active', webAuthMode === 'devices');

  if (webAuthMode === 'devices') {
    if (form) form.classList.add('hidden');
    if (loggedBar) loggedBar.classList.add('hidden');
    if (devPanel) devPanel.classList.remove('hidden');
    loadWebDevicesList();
    return;
  }
  if (devPanel) devPanel.classList.add('hidden');

  if (lic && !lic.needs_credentials && lic.identifier && webAuthMode === 'login') {
    if (form) form.classList.add('hidden');
    if (loggedBar) loggedBar.classList.remove('hidden');
    if (loggedSum) loggedSum.textContent = `✅ Conectat: ${lic.identifier} (#${lic.account_code}) • Pachet ${lic.plan} (${lic.max_devices} dev)`;
  } else {
    if (loggedBar) loggedBar.classList.add('hidden');
    if (form) form.classList.remove('hidden');
    if (btnSub) {
      btnSub.textContent = webAuthMode === 'register'
        ? (lic && lic.needs_credentials ? 'Salvează Email & PIN' : 'Creează Cont')
        : 'Intră';
    }
  }
}

async function loadWebDevicesList() {
  const listEl = document.getElementById('web-devices-list');
  const counterEl = document.getElementById('web-devices-counter');
  if (!listEl || !currentBootSessionToken) return;
  listEl.innerHTML = '<div style="color:#94a3b8;font-size:12px;">Se încarcă dispozitivele...</div>';
  try {
    const res = await fetch(`/api/auth/devices?st=${encodeURIComponent(currentBootSessionToken)}`);
    const data = await res.json();
    if (!res.ok) {
      listEl.innerHTML = `<div style="color:#fca5a5;font-size:12px;">${data.error || 'Eroare'}</div>`;
      return;
    }
    const devs = data.devices || [];
    const maxDev = Number(data.max_devices || (currentLicenseInfo && currentLicenseInfo.max_devices) || 5);
    if (counterEl) {
      counterEl.textContent = `${devs.length} / ${maxDev} dispozitive active`;
    }
    listEl.innerHTML = '';
    devs.forEach((d) => {
      const row = document.createElement('div');
      row.className = 'web-dev-row';
      const icon = d.client_type === 'tv' ? '📺' : d.client_type === 'mobile' ? '📱' : '💻';
      row.innerHTML = `<div><strong>${icon} ${d.device_label}</strong>${d.is_current ? ' <span style="color:#00e5ff;">(Acesta)</span>' : ''}<div style="font-size:11px;color:#94a3b8;">Activ: ${new Date(d.last_seen_at).toLocaleString('ro-RO')}</div></div>`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'web-dev-btn-kick';
      btn.textContent = 'Deconectează acest dispozitiv';
      btn.onclick = async () => {
        btn.disabled = true;
        await fetch('/api/auth/devices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentBootSessionToken}` },
          body: JSON.stringify({ target_device_id: d.device_id }),
        });
        if (d.is_current) {
          localStorage.removeItem('flolite_session_token');
          currentBootSessionToken = '';
          location.reload();
        } else {
          loadWebDevicesList();
        }
      };
      row.appendChild(btn);
      listEl.appendChild(row);
    });
  } catch {
    listEl.innerHTML = '<div style="color:#fca5a5;font-size:12px;">Eroare de rețea.</div>';
  }
}

function showDeviceLimitModal(limitPayload, retryCallback) {
  const ov = document.getElementById('web-device-limit-overlay');
  const sub = document.getElementById('web-limit-sub');
  const listEl = document.getElementById('web-limit-devices-list');
  const upg = document.getElementById('web-limit-upgrade-link');
  const cancelBtn = document.getElementById('btn-web-limit-cancel');
  if (!ov || !listEl) return;

  if (sub) sub.textContent = limitPayload.message || `Ai atins limita de ${limitPayload.max_devices} dispozitiv(e) active simultan.`;
  if (upg) upg.href = `/pay?code=${encodeURIComponent(limitPayload.account_code || '')}&plan=family`;
  listEl.innerHTML = '';

  (limitPayload.devices || []).forEach((d) => {
    const row = document.createElement('div');
    row.className = 'web-dev-row';
    const icon = d.client_type === 'tv' ? '📺' : d.client_type === 'mobile' ? '📱' : '💻';
    row.innerHTML = `<div><strong>${icon} ${d.device_label}</strong><div style="font-size:11px;color:#94a3b8;">Activ: ${new Date(d.last_seen_at).toLocaleString('ro-RO')}</div></div>`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'web-dev-btn-kick';
    btn.textContent = 'Deconectează acest dispozitiv';
    btn.onclick = async () => {
      btn.disabled = true;
      const r = await fetch('/api/auth/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manage_token: limitPayload.manage_token, target_device_id: d.device_id }),
      });
      if (r.ok) {
        ov.classList.add('hidden');
        if (typeof retryCallback === 'function') await retryCallback();
      } else {
        btn.disabled = false;
      }
    };
    row.appendChild(btn);
    listEl.appendChild(row);
  });

  if (cancelBtn) cancelBtn.onclick = () => ov.classList.add('hidden');
  ov.classList.remove('hidden');
}

function showWebLicenseGate(lic, allowDismiss = false) {
  const ov = document.getElementById('web-license-overlay');
  if (!ov || !lic) return;
  const titleEl = document.getElementById('web-gate-title');
  const subEl = document.getElementById('web-gate-sub');
  const codeEl = document.getElementById('web-gate-code');
  const identEl = document.getElementById('web-gate-ident');
  const payEl = document.getElementById('web-pay-link');
  const qrPayEl = document.getElementById('web-qr-pay-anchor');
  const qrUrlLbl = document.getElementById('web-qr-url-label');
  const closeTopBtn = document.getElementById('btn-web-close-top');
  const msgEl = document.getElementById('web-gate-msg');
  const canvas = document.getElementById('web-qr-canvas');

  const code = lic.account_code || lic.pairing_code || '--';
  const payUrl = lic.pay_url || (`${location.origin}/pay?code=${encodeURIComponent(code)}`);
  if (codeEl) codeEl.textContent = `#${code}`;
  if (identEl) identEl.textContent = lic.identifier ? lic.identifier : 'Fără Email/PIN configurat';
  if (payEl) payEl.href = `/pay?code=${encodeURIComponent(code)}`;
  if (qrPayEl) qrPayEl.href = `/pay?code=${encodeURIComponent(code)}`;
  if (qrUrlLbl) qrUrlLbl.textContent = payUrl.replace(/^https?:\/\//, '');
  if (canvas && typeof window.renderFloQr === 'function') {
    window.renderFloQr(canvas, payUrl);
  }

  // Default to "Salvează / Cont Nou" when Trial account has no Email/PIN yet
  if (lic.needs_credentials && !lic.identifier) {
    webAuthMode = 'register';
  } else if (webAuthMode === 'register' && lic.identifier) {
    webAuthMode = 'login';
  }

  const devMax = lic.max_devices || (lic.plan === 'solo' ? 1 : 5);
  if (lic.licensed && allowDismiss) {
    if (titleEl) titleEl.textContent = formatRemainingText(lic);
    if (subEl) subEl.textContent = `Pachet ${lic.plan === 'solo' ? 'Solo (1 dev)' : `Family / Trial (${devMax} dev + Cloud Sync)`}. Poți salva Email + PIN sau prelungi oricând.`;
    if (closeTopBtn) closeTopBtn.classList.remove('hidden');
    if (msgEl) msgEl.textContent = 'Acces activ. Poți continua vizionarea sau gestiona dispozitivele.';
    stopWebLicensePoller();
  } else {
    if (titleEl) titleEl.textContent = lic.status === 'banned' ? 'Acces Blocat pe Acest Cont' : (lic.revoked ? 'Dispozitiv Deconectat' : 'Perioada de Probă 48h a Expirat');
    if (subEl) subEl.textContent = 'Alege pachetul Solo (19 lei • 1 dev) sau Family (29 lei • 5 dev + Cloud Sync) pentru deblocare instantă.';
    if (closeTopBtn) closeTopBtn.classList.add('hidden');
    if (msgEl) msgEl.textContent = '🔄 Verificare automată activă la fiecare 4 secunde...';
    startWebLicensePoller();
  }
  syncWebAuthTabUI(lic);
  ov.classList.remove('hidden');
}

function hideWebLicenseGate() {
  const ov = document.getElementById('web-license-overlay');
  if (ov) ov.classList.add('hidden');
  stopWebLicensePoller();
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function startWebLicensePoller() {
  if (webLicensePollTimer) return;
  webLicensePollTimer = setInterval(async () => {
    if (document.visibilityState === 'hidden') return;
    try {
      const devId = getOrCreateWebDeviceId();
      const hwFp = await computeWebHardwareFp();
      const q = currentBootSessionToken
        ? `st=${encodeURIComponent(currentBootSessionToken)}&device_id=${encodeURIComponent(devId)}&fp=${encodeURIComponent(hwFp)}`
        : `device_id=${encodeURIComponent(devId)}&fp=${encodeURIComponent(hwFp)}`;
      const res = await fetch(`/api/tv/status?${q}`);
      if (!res.ok) return;
      const st = await res.json();
      updateLicenseHeaderUI(st);
      if (st.licensed && !st.locked) {
        stopWebLicensePoller();
        hideWebLicenseGate();
        await bootstrapLicensedPlayer(true);
      }
    } catch {}
  }, 12000);
}

async function notifyPlaybackStarted() {
  try {
    const devId = getOrCreateWebDeviceId();
    const hwFp = await computeWebHardwareFp();
    const res = await fetch('/api/playback/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_token: currentBootSessionToken, device_id: devId, hardware_fp: hwFp }),
    });
    const data = await res.json();
    if (res.status === 403 || !data.playable) {
      currentBootSessionToken = '';
      destroyActivePlayers();
      if (dom.video) dom.video.pause();
      if (data.account) showWebLicenseGate(data.account, false);
      return false;
    }
    if (data.account) {
      updateLicenseHeaderUI(data.account);
    }
    return true;
  } catch {
    return true;
  }
}

async function bootstrapLicensedPlayer(playAfter = true) {
  const devId = getOrCreateWebDeviceId();
  const hwFp = await computeWebHardwareFp();
  const res = await fetch('/api/tv/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      device_id: devId,
      hardware_fp: hwFp,
      device_label: getWebDeviceLabel(),
      client_type: 'web',
      session_token: currentBootSessionToken,
    }),
  });

  if (res.status === 409) {
    const errData = await res.json();
    showDeviceLimitModal(errData, () => bootstrapLicensedPlayer(playAfter));
    return false;
  }

  if (!res.ok) throw new Error('Bootstrap HTTP ' + res.status);
  const boot = await res.json();

  if (boot.revoked) {
    localStorage.removeItem('flolite_session_token');
    currentBootSessionToken = '';
  }

  updateLicenseHeaderUI(boot);
  if (!boot.licensed || boot.locked) {
    currentBootSessionToken = '';
    state.channels = [];
    state.tvChannels = [];
    state.radioChannels = [];
    destroyActivePlayers();
    if (dom.video) dom.video.pause();
    showWebLicenseGate(boot, false);
    return false;
  }

  currentBootSessionToken = boot.session_token || '';
  if (currentBootSessionToken) {
    localStorage.setItem('flolite_session_token', currentBootSessionToken);
  }

  let epgRes = {};
  try {
    const localEpgStr = localStorage.getItem('flolite_epg_cache');
    if (localEpgStr) {
      epgRes = JSON.parse(localEpgStr);
    } else {
      epgRes = await fetch('/epg_initial.json').then(r => r.json()).catch(() => ({}));
    }
  } catch {}

  state.channels = (Array.isArray(boot.channels) ? boot.channels : []).filter(
    c => !(c.group && c.group.toLowerCase().includes('international')) && !(c.id && String(c.id).startsWith('Intl:'))
  );
  state.tvChannels = state.channels.filter(c => !c.is_radio);
  state.radioChannels = state.channels.filter(c => c.is_radio);
  state.epg = epgRes || {};

  state.radioChannels.forEach(r => {
    if (!r.logo) r.logo = 'logos/Radio939.png';
  });

  hydrateCloudFavorites(boot.favorites);
  if (Array.isArray(boot.vod_progress) && boot.vod_progress.length) {
    localStorage.setItem('flolite_vod_progress', JSON.stringify(boot.vod_progress));
  }
  if (Array.isArray(boot.watchlist)) {
    localStorage.setItem('flolite_movies_watchlist', JSON.stringify(boot.watchlist));
  }
  hydrateParentalPrefs(boot.prefs);

  ensureVodCatalogLoaded().then(() => renderVodContinueWatching()).catch(() => {});
  const savedMode = localStorage.getItem('flolite_last_mode') || 'tv';
  switchMode(savedMode, playAfter);
  return true;
}

function setupWebLicenseControls() {
  const btnLic = document.getElementById('btn-license-status');
  const btnCloseTop = document.getElementById('btn-web-close-top');
  const btnCopyId = document.getElementById('btn-web-copy-id');
  const btnSharePay = document.getElementById('btn-web-share-pay');
  const btnCheck = document.getElementById('btn-web-check-lic');
  const btnRedeem = document.getElementById('btn-web-redeem');
  const inpVoucher = document.getElementById('web-voucher-input');
  const msgEl = document.getElementById('web-gate-msg');
  const tabLogin = document.getElementById('web-tab-login');
  const tabReg = document.getElementById('web-tab-register');
  const tabDev = document.getElementById('web-tab-devices');
  const authIdent = document.getElementById('web-auth-ident');
  const authPin = document.getElementById('web-auth-pin');
  const btnAuthSub = document.getElementById('btn-web-auth-submit');
  const btnLogout = document.getElementById('btn-web-logout');

  if (btnLic) {
    btnLic.addEventListener('click', () => {
      if (currentLicenseInfo) showWebLicenseGate(currentLicenseInfo, Boolean(currentLicenseInfo.licensed));
    });
  }
  if (tabLogin) tabLogin.addEventListener('click', () => { webAuthMode = 'login'; syncWebAuthTabUI(currentLicenseInfo); });
  if (tabReg) tabReg.addEventListener('click', () => { webAuthMode = 'register'; syncWebAuthTabUI(currentLicenseInfo); });
  if (tabDev) tabDev.addEventListener('click', () => { webAuthMode = 'devices'; syncWebAuthTabUI(currentLicenseInfo); });

  if (btnLogout) {
    btnLogout.addEventListener('click', () => {
      localStorage.removeItem('flolite_session_token');
      currentBootSessionToken = '';
      webAuthMode = 'login';
      if (currentLicenseInfo) currentLicenseInfo = { ...currentLicenseInfo, needs_credentials: true };
      syncWebAuthTabUI(currentLicenseInfo);
    });
  }

  if (btnAuthSub) {
    const executeAuth = async () => {
      const identifier = (authIdent && authIdent.value || '').trim();
      const pin = (authPin && authPin.value || '').trim();
      btnAuthSub.disabled = true;
      if (msgEl) msgEl.textContent = 'Se procesează contul...';
      try {
        const isSavingGuest = webAuthMode === 'register' && currentLicenseInfo && currentLicenseInfo.needs_credentials && currentBootSessionToken;
        const endpoint = isSavingGuest ? '/api/auth/profile' : (webAuthMode === 'register' ? '/api/auth/register' : '/api/auth/login');
        const hwFp = await computeWebHardwareFp();
        const payload = isSavingGuest
          ? { identifier, pin, session_token: currentBootSessionToken }
          : { identifier, pin, device_id: getOrCreateWebDeviceId(), hardware_fp: hwFp, device_label: getWebDeviceLabel(), client_type: 'web', migrate_current: true };
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (res.status === 409 && data.error === 'DEVICE_LIMIT_REACHED') {
          showDeviceLimitModal(data, executeAuth);
          if (msgEl) msgEl.textContent = data.message;
        } else if (res.ok && data.ok) {
          if (data.session_token) {
            currentBootSessionToken = data.session_token;
            localStorage.setItem('flolite_session_token', data.session_token);
          }
          if (msgEl) msgEl.textContent = '✅ Cont conectat! Se sincronizează preferințele...';
          await bootstrapLicensedPlayer(true);
          hideWebLicenseGate();
        } else {
          if (msgEl) msgEl.textContent = data.error || 'Eroare autentificare.';
        }
      } catch {
        if (msgEl) msgEl.textContent = 'Eroare de conexiune.';
      }
      btnAuthSub.disabled = false;
    };
    btnAuthSub.addEventListener('click', executeAuth);
  }

  if (btnCloseTop) btnCloseTop.addEventListener('click', hideWebLicenseGate);
  if (btnCopyId) {
    btnCopyId.addEventListener('click', async () => {
      const code = (currentLicenseInfo && (currentLicenseInfo.account_code || currentLicenseInfo.pairing_code)) || '';
      if (!code) return;
      const txt = `#${code}`;
      try {
        await navigator.clipboard.writeText(txt);
        btnCopyId.textContent = '✅ Copiat';
        setTimeout(() => { btnCopyId.textContent = '📋 Copiază ID'; }, 1800);
        if (msgEl) msgEl.textContent = `ID-ul ${txt} a fost copiat!`;
      } catch {
        if (msgEl) msgEl.textContent = `ID Cont: ${txt}`;
      }
    });
  }
  if (btnSharePay) {
    btnSharePay.addEventListener('click', async () => {
      const code = (currentLicenseInfo && (currentLicenseInfo.account_code || currentLicenseInfo.pairing_code)) || '';
      const payUrl = (currentLicenseInfo && currentLicenseInfo.pay_url) || `${location.origin}/pay?code=${encodeURIComponent(code)}`;
      if (navigator.share) {
        try {
          await navigator.share({ title: 'Flo Lite TV • Plată Abonament', text: `Activare cont #${code}`, url: payUrl });
          return;
        } catch {}
      }
      try {
        await navigator.clipboard.writeText(payUrl);
        btnSharePay.textContent = '✅ Link copiat';
        setTimeout(() => { btnSharePay.textContent = '📤 Share link plată'; }, 1800);
        if (msgEl) msgEl.textContent = 'Linkul de plată a fost copiat!';
      } catch {
        location.href = payUrl;
      }
    });
  }
  if (btnCheck) {
    btnCheck.addEventListener('click', async () => {
      if (msgEl) msgEl.textContent = 'Se verifică licența pe server...';
      try {
        const ok = await bootstrapLicensedPlayer(true);
        if (ok) {
          if (msgEl) msgEl.textContent = '✅ Status actualizat.';
          if (currentLicenseInfo) showWebLicenseGate(currentLicenseInfo, Boolean(currentLicenseInfo.licensed));
        } else if (msgEl) {
          msgEl.textContent = 'Încă blocat. Achită sau introdu un cod voucher.';
        }
      } catch {
        if (msgEl) msgEl.textContent = 'Eroare la conectare cu serverul.';
      }
    });
  }
  if (btnRedeem && inpVoucher) {
    btnRedeem.addEventListener('click', async () => {
      const code = (inpVoucher.value || '').trim().toUpperCase();
      if (!code) return;
      btnRedeem.disabled = true;
      try {
        const res = await fetch('/api/tv/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device_id: getOrCreateWebDeviceId(), session_token: currentBootSessionToken, code })
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          inpVoucher.value = '';
          if (msgEl) msgEl.textContent = `✅ Activare reușită (+${data.days_added} zile)! Se încarcă canalele...`;
          const ok = await bootstrapLicensedPlayer(true);
          if (ok) hideWebLicenseGate();
        } else {
          if (msgEl) msgEl.textContent = data.error || 'Cod invalid sau deja utilizat.';
        }
      } catch {
        if (msgEl) msgEl.textContent = 'Eroare de rețea la activare.';
      }
      btnRedeem.disabled = false;
    });
  }
}

/**
 * Flo Lite TV - Web Progressive Player
 * Ultra-fast, lightweight IPTV & Radio client with HLS.js, EPG, & Winamp Visualizer.
 */

// Application State
const state = {
  channels: [],
  tvChannels: [],
  radioChannels: [],
  epg: {},
  currentMode: 'tv', // 'tv', 'radio', or 'vod'
  currentCategory: 'TOATE',
  searchQuery: '',
  filteredChannels: [],
  currentChannel: null,
  lastTvChannel: null,
  lastRadioChannel: null,
  focusedIndex: 0,
  proxyMode: localStorage.getItem('flolite_proxy_mode') || 'auto',
  customProxyUrl: localStorage.getItem('flolite_custom_proxy') || '',
  aspectRatio: localStorage.getItem('flolite_aspect_ratio') || 'contain',
  isStatsVisible: false,
  statsInterval: null,
  aspectToastTimeout: null,
  shaka: null,
  shakaWatchdog: null,
  hls: null,
  mpegts: null,
  playSeq: 0,
  activeEngineName: '',
  osdTimeout: null,
  numBuffer: '',
  numBufferTimeout: null,
  // VOD State
  cartoonixCatalog: [],
  cinepubCatalog: [],
  cinemaratonCatalog: [],
  cinemaratonCategories: [],
  vodLoaded: false,
  activeVodPlatform: 'cartoonix', // 'cartoonix', 'cinepub', or 'cinemaraton'
  currentVodCategory: 'Toate',
  vodSearchQuery: '',
  currentVodShow: null,
  currentVodEpisode: null,
  currentVodMovie: null,
  isVodPlaying: false
};

const CARTOONIX_BEARER_TOKEN = "";

// DOM References
const dom = {
  mainContent: document.getElementById('main-content'),
  playerSection: document.getElementById('player-section'),
  video: document.getElementById('video-player'),
  youtubePlayer: document.getElementById('youtube-player'),
  playerWrapper: document.getElementById('player-wrapper'),
  vodTheatreBar: document.getElementById('vod-theatre-bar'),
  btnVodBackCatalog: document.getElementById('btn-vod-back-catalog'),
  vodTheatreBadge: document.getElementById('vod-theatre-badge'),
  vodTheatreTitle: document.getElementById('vod-theatre-title'),
  btnVodPrevEp: document.getElementById('btn-vod-prev-ep'),
  btnVodNextEp: document.getElementById('btn-vod-next-ep'),
  btnVodClosePlayer: document.getElementById('btn-vod-close-player'),
  playerControlsBar: document.querySelector('.player-controls-bar'),
  radioBackdrop: document.getElementById('radio-backdrop'),
  radioLogo: document.getElementById('radio-logo'),
  radioName: document.getElementById('radio-name'),
  radioGenre: document.getElementById('radio-genre'),
  aspectToast: document.getElementById('aspect-toast'),
  statsOverlay: document.getElementById('stats-overlay'),
  btnCloseStats: document.getElementById('btn-close-stats'),
  statChannel: document.getElementById('stat-channel'),
  statEngine: document.getElementById('stat-engine'),
  statResolution: document.getElementById('stat-resolution'),
  statViewport: document.getElementById('stat-viewport'),
  statAspect: document.getElementById('stat-aspect'),
  statBuffer: document.getElementById('stat-buffer'),
  statBitrate: document.getElementById('stat-bitrate'),
  statFrames: document.getElementById('stat-frames'),
  statNetwork: document.getElementById('stat-network'),
  statAudio: document.getElementById('stat-audio'),
  osdBanner: document.getElementById('osd-banner'),
  osdLogo: document.getElementById('osd-logo'),
  osdNum: document.getElementById('osd-channel-num'),
  osdName: document.getElementById('osd-channel-name'),
  osdRes: document.getElementById('osd-badge-res'),
  osdGroup: document.getElementById('osd-group'),
  osdEpgNow: document.getElementById('osd-epg-now'),
  osdEpgTitle: document.getElementById('osd-epg-title'),
  osdEpgTime: document.getElementById('osd-epg-time'),
  osdProgressBar: document.getElementById('osd-progress-bar'),
  osdProgressFill: document.getElementById('osd-progress-fill'),
  spinner: document.getElementById('player-spinner'),
  pillChannel: document.getElementById('pill-current-channel'),
  detailName: document.getElementById('detail-name'),
  detailSub: document.getElementById('detail-sub'),
  detailLogo: document.getElementById('detail-logo'),
  badgeTechRes: document.getElementById('badge-tech-res'),
  badgeTechCodec: document.getElementById('badge-tech-codec'),
  epgLiveTime: document.getElementById('epg-live-time'),
  epgLiveTitle: document.getElementById('epg-live-title'),
  epgLiveSynopsis: document.getElementById('epg-live-synopsis'),
  epgMeterFill: document.getElementById('epg-meter-fill'),
  epgNextItem: document.getElementById('epg-next-item'),
  epgNextTime: document.getElementById('epg-next-time'),
  epgNextTitle: document.getElementById('epg-next-title'),
  categoriesBar: document.getElementById('categories-bar'),
  channelsContainer: document.getElementById('channels-container'),
  channelsSection: document.getElementById('channels-section'),
  channelCounter: document.getElementById('channel-counter'),
  btnModeTv: document.getElementById('btn-mode-tv'),
  btnModeMovies: document.getElementById('btn-mode-movies'),
  btnModeRadio: document.getElementById('btn-mode-radio'),
  btnModeVod: document.getElementById('btn-mode-vod'),
  headerSearchRow: document.getElementById('header-search-row'),
  moviesSection: document.getElementById('movies-section'),
  vodSection: document.getElementById('vod-section'),
  vodNowWatchingBar: document.getElementById('vod-now-watching-bar'),
  nowWatchingTitle: document.getElementById('now-watching-title'),
  btnScrollToPlayer: document.getElementById('btn-scroll-to-player'),
  tabVodCartoonix: document.getElementById('tab-vod-cartoonix'),
  tabVodCinepub: document.getElementById('tab-vod-cinepub'),
  tabVodCinemaraton: document.getElementById('tab-vod-cinemaraton'),
  vodSearchInput: document.getElementById('vod-search-input'),
  btnClearVodSearch: document.getElementById('btn-clear-vod-search'),
  vodCategoriesBar: document.getElementById('vod-categories-bar'),
  vodGridContainer: document.getElementById('vod-grid-container'),
  vodModal: document.getElementById('vod-modal'),
  vodModalTitle: document.getElementById('vod-modal-title'),
  vodModalBody: document.getElementById('vod-modal-body'),
  btnCloseVodModal: document.getElementById('btn-close-vod-modal'),
  searchInput: document.getElementById('search-input'),
  btnClearSearch: document.getElementById('btn-clear-search'),
  btnPlayPause: document.getElementById('btn-play-pause'),
  btnPrev: document.getElementById('btn-prev'),
  btnNext: document.getElementById('btn-next'),
  btnMute: document.getElementById('btn-mute'),
  volumeSlider: document.getElementById('volume-slider'),
  btnFullscreen: document.getElementById('btn-fullscreen'),
  btnPip: document.getElementById('btn-pip'),
  btnServer: document.getElementById('btn-server'),
  btnQuality: document.getElementById('btn-quality'),
  btnAudioTrack: document.getElementById('btn-audio-track'),
  btnSubtitles: document.getElementById('btn-subtitles'),
  btnPlayerMore: document.getElementById('btn-player-more'),
  playerMoreMenu: document.getElementById('player-more-menu'),
  playerMoreList: document.getElementById('player-more-list'),
  btnClosePlayerMore: document.getElementById('btn-close-player-more'),
  trackPickerMenu: document.getElementById('track-picker-menu'),
  trackPickerTitle: document.getElementById('track-picker-title'),
  trackPickerList: document.getElementById('track-picker-list'),
  btnCloseTrackPicker: document.getElementById('btn-close-track-picker'),
  btnAspect: document.getElementById('btn-aspect'),
  btnStats: document.getElementById('btn-stats'),
  btnAbout: document.getElementById('btn-about'),
  aboutModal: document.getElementById('about-modal'),
  btnCloseAbout: document.getElementById('btn-close-about'),
  btnAboutClose: document.getElementById('btn-about-close'),
  btnEpgGuide: document.getElementById('btn-epg-guide'),
  btnPlayerEpg: document.getElementById('btn-player-epg'),
  btnDetailsEpg: document.getElementById('btn-details-epg'),
  epgModal: document.getElementById('epg-modal'),
  btnCloseEpgModal: document.getElementById('btn-close-epg-modal'),
  epgSyncStatus: document.getElementById('epg-sync-status'),
  epgTabChannels: document.getElementById('epg-tab-channels'),
  epgTabSchedule: document.getElementById('epg-tab-schedule'),
  epgSearchInput: document.getElementById('epg-search-input'),
  btnClearEpgSearch: document.getElementById('btn-clear-epg-search'),
  epgGuideBody: document.getElementById('epg-guide-body'),
  epgChannelsPane: document.getElementById('epg-channels-pane'),
  epgSchedulePane: document.getElementById('epg-schedule-pane'),
  btnEpgBackChannels: document.getElementById('btn-epg-back-channels'),
  epgHeroLogo: document.getElementById('epg-hero-logo'),
  epgHeroName: document.getElementById('epg-hero-name'),
  epgHeroGroup: document.getElementById('epg-hero-group'),
  btnEpgWatch: document.getElementById('btn-epg-watch'),
  epgDayFilters: document.getElementById('epg-day-filters'),
  epgTimelineList: document.getElementById('epg-timeline-list'),
  btnSettings: document.getElementById('btn-settings'),
  settingsModal: document.getElementById('settings-modal'),
  btnCloseSettings: document.getElementById('btn-close-settings'),
  btnSaveSettings: document.getElementById('btn-save-settings'),
  proxyModeSelect: document.getElementById('proxy-mode-select'),
  customProxyGroup: document.getElementById('custom-proxy-group'),
  customProxyInput: document.getElementById('custom-proxy-url')
};

// Initialize Application
async function init() {
  setupEventListeners();
  setupSettings();
  setupAboutModal();
  setupEpgGuide();
  setupWebLicenseControls();
  applyAspectRatio(state.aspectRatio, false);
  setupKeyboardShortcuts();

  try {
    await bootstrapLicensedPlayer(true);
    setInterval(updateLiveEpgUI, 30000);
    setTimeout(syncEpgFromNetwork, 4000);
    setInterval(async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const devId = getOrCreateWebDeviceId();
        const q = currentBootSessionToken
          ? `st=${encodeURIComponent(currentBootSessionToken)}&device_id=${encodeURIComponent(devId)}`
          : `device_id=${encodeURIComponent(devId)}`;
        const r = await fetch(`/api/tv/status?${q}`);
        if (r.ok) {
          const st = await r.json();
          updateLicenseHeaderUI(st);
          if (!st.licensed || st.locked) {
            currentBootSessionToken = '';
            state.channels = [];
            destroyActivePlayers();
            if (dom.video) dom.video.pause();
            showWebLicenseGate(st, false);
          }
        }
      } catch {}
    }, 5 * 60 * 1000);
  } catch (err) {
    console.error('Eroare la incarcarea datelor:', err);
  }
}

// Switch Mode (TV / Movies / Radio / VOD)
function switchMode(mode, playTarget = true) {
  state.currentMode = mode;
  localStorage.setItem('flolite_last_mode', mode);

  if (dom.btnModeTv) dom.btnModeTv.classList.toggle('active', mode === 'tv');
  if (dom.btnModeMovies) dom.btnModeMovies.classList.toggle('active', mode === 'movies');
  if (dom.btnModeVod) dom.btnModeVod.classList.toggle('active', mode === 'vod');
  if (dom.btnModeRadio) dom.btnModeRadio.classList.toggle('active', mode === 'radio');

  if (dom.headerSearchRow) {
    dom.headerSearchRow.classList.toggle('hidden', mode === 'movies' || mode === 'vod');
  }

  if (mode === 'movies') {
    if (dom.mainContent) {
      dom.mainContent.classList.add('mode-movies');
      dom.mainContent.classList.remove('mode-tv', 'mode-radio', 'mode-vod', 'vod-playing');
    }
    destroyActivePlayers();
    dom.video.pause();
    if (dom.youtubePlayer) { dom.youtubePlayer.src = ''; dom.youtubePlayer.classList.add('hidden'); }
    state.isVodPlaying = false;
    if (dom.radioBackdrop) dom.radioBackdrop.classList.add('hidden');
    if (dom.playerSection) dom.playerSection.classList.add('hidden');
    if (dom.channelsSection) dom.channelsSection.classList.add('hidden');
    if (dom.vodSection) dom.vodSection.classList.add('hidden');
    if (dom.moviesSection) dom.moviesSection.classList.remove('hidden');
    renderMoviesShowcase();
    return;
  }

  if (dom.moviesSection) dom.moviesSection.classList.add('hidden');

  if (mode === 'vod') {
    if (dom.mainContent) {
      dom.mainContent.classList.add('mode-vod');
      dom.mainContent.classList.remove('mode-tv', 'mode-radio', 'mode-movies');
    }

    dom.channelsSection.classList.add('hidden');
    dom.vodSection.classList.remove('hidden');

    // Pause any live TV or Radio stream
    destroyActivePlayers();
    dom.video.pause();
    dom.radioBackdrop.classList.add('hidden');

    // If not actively playing a VOD title, hide player section so catalog is 100% full width
    if (!state.isVodPlaying) {
      if (dom.playerSection) dom.playerSection.classList.add('hidden');
      if (dom.mainContent) dom.mainContent.classList.remove('vod-playing');
      if (dom.vodTheatreBar) dom.vodTheatreBar.classList.add('hidden');
      if (dom.vodNowWatchingBar) dom.vodNowWatchingBar.classList.add('hidden');
    } else {
      if (dom.playerSection) dom.playerSection.classList.remove('hidden');
      if (dom.mainContent) dom.mainContent.classList.add('vod-playing');
      if (dom.vodTheatreBar) dom.vodTheatreBar.classList.remove('hidden');
      if (dom.vodNowWatchingBar) dom.vodNowWatchingBar.classList.remove('hidden');
    }

    loadAndRenderVod();
    return;
  }

  // TV or Radio mode
  if (dom.mainContent) {
    dom.mainContent.classList.remove('mode-vod', 'vod-playing', 'mode-movies');
    dom.mainContent.classList.add(mode === 'tv' ? 'mode-tv' : 'mode-radio');
  }

  if (dom.vodTheatreBar) dom.vodTheatreBar.classList.add('hidden');
  if (dom.vodNowWatchingBar) dom.vodNowWatchingBar.classList.add('hidden');
  dom.vodSection.classList.add('hidden');
  if (dom.playerSection) dom.playerSection.classList.remove('hidden');
  dom.channelsSection.classList.remove('hidden');

  // Stop any active VOD YouTube iframe
  if (dom.youtubePlayer) {
    dom.youtubePlayer.src = '';
    dom.youtubePlayer.classList.add('hidden');
  }
  state.isVodPlaying = false;

  state.currentCategory = 'TOATE';

  buildCategories();
  filterAndRenderChannels();

  if (playTarget) {
    let target = null;
    if (mode === 'tv') {
      const savedTvId = localStorage.getItem('flolite_last_tv_channel_id') || localStorage.getItem('flolite_last_channel_id');
      target = state.lastTvChannel || state.tvChannels.find(c => c.id === savedTvId) || state.tvChannels[0];
    } else {
      const savedRadioId = localStorage.getItem('flolite_last_radio_channel_id');
      target = state.lastRadioChannel || state.radioChannels.find(c => c.id === savedRadioId) || state.radioChannels[0];
    }

    if (target) {
      playChannel(target);
      const cardIdx = state.filteredChannels.indexOf(target);
      if (cardIdx >= 0) focusCard(cardIdx);
    }
  }
}

// Favorites Management
function getFavorites() {
  try {
    return JSON.parse(localStorage.getItem('flolite_favorites')) || [];
  } catch (e) {
    return [];
  }
}

function isFavorite(channelId) {
  return getFavorites().includes(channelId);
}

function toggleFavorite(channelId) {
  let favs = getFavorites();
  if (favs.includes(channelId)) {
    favs = favs.filter(id => id !== channelId);
  } else {
    favs.push(channelId);
  }
  localStorage.setItem('flolite_favorites', JSON.stringify(favs));
  pushFavoritesToCloud(favs);
  return favs.includes(channelId);
}

function normalizeCategory(str) {
  return (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

// Category Icon Resolver
function getCategoryIcon(cat, mode) {
  const norm = normalizeCategory(cat);
  if (norm === 'favorite' || norm === 'favorit') return '⭐';
  if (norm === 'toate') return mode === 'tv' ? '✨' : '📻';
  if (norm.includes('general')) return '📡';
  if (norm.includes('stiri')) return '📰';
  if (norm.includes('sport')) return '⚽';
  if (norm.includes('film') || norm.includes('cinema') || norm.includes('hbo')) return '🎬';
  if (norm.includes('doc')) return '🦁';
  if (norm.includes('folclor')) return '🎻';
  if (norm.includes('relig')) return '✝️';
  if (norm.includes('muzic') || norm.includes('music')) return '🎵';
  if (norm.includes('cartoonix')) return '👶';
  if (norm.includes('desene') || norm.includes('copii') || norm.includes('kids') || norm.includes('animat')) return '🧸';
  if (norm.includes('4k') || norm.includes('uhd')) return '💎';
  if (norm.includes('adult')) return '🔞';
  if (norm.includes('moldova')) return '🇲🇩';
  if (norm.includes('romania') || norm.includes('national')) return '🇷🇴';
  if (norm.includes('transilvania')) return '🌲';
  if (norm.includes('banat')) return '🏰';
  if (norm.includes('muntenia')) return '🏙️';
  if (norm.includes('oltenia')) return '🌄';
  if (norm.includes('dobrogea') || norm.includes('mare')) return '🌊';
  if (norm.includes('diaspora')) return '✈️';
  if (norm.includes('internat')) return '🌍';
  if (norm.includes('oldies') || norm.includes('retro')) return '🎙️';
  if (norm.includes('greek')) return '🏛️';
  if (norm.includes('rock') || norm.includes('alt') || norm.includes('pop')) return '🎸';
  if (norm.includes('undernet') || norm.includes('ip') || norm.includes('online')) return '🌐';
  return mode === 'tv' ? '📺' : '📻';
}

// Build Categories Chips
(function syncBrandVersion() {
  fetch('/api/version.json', { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(d => {
      const el = document.getElementById('web-brand-version');
      if (el && d && d.web && d.web.versionName) el.textContent = 'v' + d.web.versionName;
    })
    .catch(() => {});
})();

function buildCategories() {
  let categories = [];
  if (state.currentMode === 'tv') {
    // Exact requested order: Favorite, Toate, 4K, Generaliste, Stiri, Sport, Filme, Documentare, Desene animate, Cartoonix Live, Muzica, Muzica folclorica, Moldova, Adult
    categories = [
      'Favorite',
      'Toate',
      '4K',
      'Generaliste',
      'Știri',
      'Sport',
      'Filme',
      'Documentare',
      'Desene animate',
      'Cartoonix Live',
      'Muzică',
      'Muzica Folclorica',
      'Religioase',
      'Moldova',
      'Adult'
    ];
  } else {
    const radioGroups = new Set();
    state.radioChannels.forEach(c => {
      let grp = (c.group || 'Altele').replace('Radio - ', '').replace('Romania', 'România').trim();
      radioGroups.add(grp);
    });
    const sortedRadioGroups = Array.from(radioGroups).sort((a, b) => a.localeCompare(b, 'ro'));
    categories = ['Favorite', 'Toate', ...sortedRadioGroups];
  }

  // Ensure current category is valid
  const validNorms = categories.map(c => normalizeCategory(c));
  if (!validNorms.includes(normalizeCategory(state.currentCategory))) {
    state.currentCategory = 'Toate';
  }

  dom.categoriesBar.innerHTML = '';

  categories.forEach(cat => {
    const chip = document.createElement('button');
    const isActive = normalizeCategory(cat) === normalizeCategory(state.currentCategory);
    chip.className = `category-chip ${isActive ? 'active' : ''}`;
    const icon = getCategoryIcon(cat, state.currentMode);
    chip.innerHTML = `<span class="category-icon">${icon}</span><span class="category-text">${cat}</span>`;
    chip.addEventListener('click', () => {
      if (normalizeCategory(cat) === 'adult' && !getParentalPrefs().adult_unlocked) {
        promptWebAdultPin(() => {
          state.currentCategory = cat;
          document.querySelectorAll('.category-chip').forEach(el => el.classList.remove('active'));
          chip.classList.add('active');
          filterAndRenderChannels();
        });
        return;
      }
      state.currentCategory = cat;
      document.querySelectorAll('.category-chip').forEach(el => el.classList.remove('active'));
      chip.classList.add('active');
      filterAndRenderChannels();
    });
    dom.categoriesBar.appendChild(chip);
  });
}

// Parental PIN (0000 default, Cloud-synced across all 5 devices on account)
function getParentalPrefs() {
  const pin = localStorage.getItem('flolite_parental_pin') || '0000';
  const unlocked = localStorage.getItem('flolite_adult_unlocked') === '1';
  return { parental_pin: /^\d{4}$/.test(pin) ? pin : '0000', adult_unlocked: unlocked };
}

function hydrateParentalPrefs(prefs) {
  if (!prefs || typeof prefs !== 'object') return;
  if (/^\d{4}$/.test(String(prefs.parental_pin || ''))) {
    localStorage.setItem('flolite_parental_pin', String(prefs.parental_pin));
  }
  if (prefs.adult_unlocked !== undefined) {
    localStorage.setItem('flolite_adult_unlocked', prefs.adult_unlocked ? '1' : '0');
  }
  updateParentalSettingsUi();
}

function pushParentalPrefsToCloud() {
  if (!currentBootSessionToken) return;
  const p = getParentalPrefs();
  fetch('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentBootSessionToken}` },
    body: JSON.stringify({ prefs: p }),
  }).catch(() => {});
}

function updateParentalSettingsUi() {
  const st = document.getElementById('parental-status-text');
  const btn = document.getElementById('btn-toggle-adult-lock');
  const p = getParentalPrefs();
  if (st) {
    st.textContent = p.adult_unlocked
      ? `Status: 🔓 Deblocat (Conținutul Adult & 18+ este permis • PIN curent salvat în cloud)`
      : `Status: 🔒 Blocat (Se cere PIN la canale Adult & conținut 18+ • Default: 0000)`;
  }
  if (btn) {
    btn.textContent = p.adult_unlocked ? '🔒 Blochează Adult & 18+' : '🔓 Deblochează 18+ cu PIN';
  }
}

function promptWebAdultPin(onUnlocked) {
  const p = getParentalPrefs();
  if (p.adult_unlocked) {
    onUnlocked();
    return;
  }
  const entered = window.prompt('🔒 Conținut 18+ protejat cu PIN.\nIntrodu codul PIN (implicit 0000):', '');
  if (entered === null) return;
  if (String(entered).trim() === p.parental_pin) {
    localStorage.setItem('flolite_adult_unlocked', '1');
    updateParentalSettingsUi();
    pushParentalPrefsToCloud();
    onUnlocked();
  } else {
    alert('❌ PIN incorect! Verifică sau resetează PIN-ul din Setări.');
  }
}

// Auto-Play & Netflix-style "Are you still watching?" guard (3 consecutive auto episodes)
let vodConsecutiveAutoEps = 0;
function showStillWatchingPrompt(label, onContinue, onStop) {
  const modal = document.getElementById('still-watching-modal');
  const desc = document.getElementById('still-watching-desc');
  const btnCont = document.getElementById('btn-still-continue');
  const btnStop = document.getElementById('btn-still-stop');
  if (!modal || !btnCont || !btnStop) {
    onContinue();
    return;
  }
  if (desc) desc.textContent = label || 'Au rulat mai multe episoade automat. Mai ești acolo și dorești să continui?';
  modal.classList.remove('hidden');
  btnCont.onclick = () => {
    modal.classList.add('hidden');
    vodConsecutiveAutoEps = 0;
    onContinue();
  };
  btnStop.onclick = () => {
    modal.classList.add('hidden');
    if (onStop) onStop();
  };
}

// Filter and Render Channel Cards
function filterAndRenderChannels() {
  const sourceList = (state.currentMode === 'tv') ? state.tvChannels : state.radioChannels;
  const query = state.searchQuery.toLowerCase().trim();
  const currentCatNorm = normalizeCategory(state.currentCategory);
  const favList = getFavorites();

  state.filteredChannels = sourceList.filter(c => {
    const channelGroupNorm = normalizeCategory(c.group);

    // 1. Favorite Category Filter
    if (currentCatNorm === 'favorite' || currentCatNorm === 'favorit') {
      if (!favList.includes(c.id)) {
        return false;
      }
    }
    // 2. Toate Category Filter: ELIMINATE Adult channels!
    else if (currentCatNorm === 'toate') {
      if (channelGroupNorm.includes('adult')) {
        return false; // Adult channels are excluded from Toate!
      }
    }
    // 3. Adult Category Filter
    else if (currentCatNorm === 'adult') {
      if (!channelGroupNorm.includes('adult')) {
        return false;
      }
    }
    // 3b. Cartoonix Live Category Filter
    else if (currentCatNorm.includes('cartoonix')) {
      if (!channelGroupNorm.includes('cartoonix') && !(c.url && c.url.startsWith('cartoonix://'))) {
        return false;
      }
    }
    // 3c. Desene Animate (includes standard Desene + Cartoonix)
    else if (currentCatNorm.includes('desene') || currentCatNorm.includes('copii')) {
      if (!channelGroupNorm.includes('desene') && !channelGroupNorm.includes('copii') && !channelGroupNorm.includes('cartoonix') && !(c.url && c.url.startsWith('cartoonix://'))) {
        return false;
      }
    }
    // 4. Specific Category Match
    else {
      if (channelGroupNorm !== currentCatNorm && !channelGroupNorm.includes(currentCatNorm) && !currentCatNorm.includes(channelGroupNorm)) {
        return false;
      }
    }

    // Search query match
    if (query) {
      const matchName = c.name && c.name.toLowerCase().includes(query);
      const matchGroup = c.group && c.group.toLowerCase().includes(query);
      return matchName || matchGroup;
    }
    return true;
  });

  // Sort alphabetically in all categories (including TOATE) with Romanian locale collation
  state.filteredChannels.sort((a, b) => {
    return (a.name || '').localeCompare(b.name || '', 'ro', { sensitivity: 'base', numeric: true });
  });

  if (dom.channelCounter) {
    dom.channelCounter.textContent = `${state.filteredChannels.length} ${state.currentMode === 'tv' ? 'Canale TV' : 'Posturi Radio'}`;
  }
  dom.channelsContainer.innerHTML = '';

  if (state.filteredChannels.length === 0) {
    if (currentCatNorm === 'favorite' || currentCatNorm === 'favorit') {
      dom.channelsContainer.innerHTML = `
        <div class="empty-favorites-box">
          <span class="empty-fav-icon">⭐</span>
          <h3>Niciun canal la Favorite</h3>
          <p>Apasă pe steluța ☆ de pe orice canal pentru a-l salva în lista ta de favorite!</p>
        </div>
      `;
      return;
    } else {
      dom.channelsContainer.innerHTML = `
        <div class="empty-favorites-box">
          <span class="empty-fav-icon">🔍</span>
          <h3>Niciun rezultat găsit</h3>
          <p>Nu există canale care să corespundă căutării în această categorie.</p>
        </div>
      `;
      return;
    }
  }

  state.filteredChannels.forEach((c, index) => {
    const card = document.createElement('div');
    const isPlaying = state.currentChannel && state.currentChannel.id === c.id;
    const isFav = favList.includes(c.id);

    card.className = `channel-card ${isPlaying ? 'active' : ''}`;
    card.tabIndex = 10 + index;
    card.dataset.index = index;

    // EPG Snippet
    let epgSnippet = c.group || '';
    if (!c.is_radio && c.epg_id && state.epg[c.epg_id]) {
      const currentProg = getCurrentEpg(c.epg_id);
      if (currentProg) {
        epgSnippet = `Acum: ${currentProg.title}`;
      }
    }

    // Badge
    let badgeHtml = '';
    if (!c.is_radio) {
      const res = (c.resolution || 'HD').toUpperCase();
      badgeHtml = `<span class="channel-card-badge ${res === '4K' ? 'badge-4k' : ''}">${res}</span>`;
    }

    const logoSrc = c.logo ? c.logo : (c.is_radio ? 'logos/discomix.png' : 'logos/acasa4k.png');

    card.innerHTML = `
      <span class="channel-card-num">${index + 1}</span>
      <img class="channel-card-logo" src="${logoSrc}" alt="" loading="lazy">
      <div class="channel-card-info">
        <div class="channel-card-name">${isPlaying ? '▶ ' : ''}${c.name}</div>
        <div class="channel-card-epg">${epgSnippet}</div>
      </div>
      ${badgeHtml}
      <button class="btn-fav-star ${isFav ? 'active' : ''}" title="${isFav ? 'Elimină din Favorite' : 'Adaugă la Favorite'}" aria-label="Favorite">
        ${isFav ? '★' : '☆'}
      </button>
    `;

    // Star Click: Toggle Favorite
    const starBtn = card.querySelector('.btn-fav-star');
    if (starBtn) {
      starBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nowFav = toggleFavorite(c.id);
        starBtn.classList.toggle('active', nowFav);
        starBtn.textContent = nowFav ? '★' : '☆';
        starBtn.title = nowFav ? 'Elimină din Favorite' : 'Adaugă la Favorite';

        if (currentCatNorm === 'favorite' || currentCatNorm === 'favorit') {
          filterAndRenderChannels();
        }
      });
    }

    card.addEventListener('click', () => {
      playChannel(c);
      focusCard(index);
    });

    dom.channelsContainer.appendChild(card);
  });
}

// Direct CORS-capable official CDNs verified for https://flotvlite.pages.dev (when no custom Referer is required)
function isCorsDirectCdn(rawUrl) {
  if (!rawUrl || !rawUrl.startsWith('https://')) return false;
  if (/\/\/(live3ro\.antenaplay\.ro|tvr-3\.lg\.mncdn\.com|tvr-cultural\.lg\.mncdn\.com)\b/i.test(rawUrl)) return false;
  return /\/\/([^/]+\.)?(antenaplay\.ro|broadcasting\.ro|cmero-ott-live\.ssl\.cdn\.cra\.cz|lg\.mncdn\.com|trm\.md|livemetropolatv\.ro|lotus\.stingray\.com|netstreaming\.eu|akamaized\.net|cloudfront\.net|wurl\.com|privesc\.eu|dai\.google\.com|streams\.radiozum\.md|moldovatv\.ro)\b/i.test(rawUrl);
}

function isDirectAntenaPlayNoRef(rawUrl, s) {
  if (!rawUrl || !/\/\/[^/]+\.antenaplay\.ro\b/i.test(rawUrl)) return false;
  const hdrs = (s && s.headers) || {};
  return !(hdrs.Referer || hdrs['http-referrer']);
}

function isCanaleTvBlockedOnCf(rawUrl) {
  if (!rawUrl) return false;
  return /(\.(shop|cfd|pw|space)\/|\bcool-itv\.com\b|\bcool-tv\.net\b)/i.test(rawUrl);
}

function getWebStreamTier(s) {
  const u = (s && s.url) || '';
  if (!u) return 9;
  const hdrs = (s && s.headers && Object.keys(s.headers).length > 0) ? s.headers : {};
  const hasRef = Boolean(hdrs.Referer || hdrs['http-referrer']);
  if (!hasRef && isCorsDirectCdn(u)) return 1; // Instant 0ms browser CORS
  if (/dokagents\.site/i.test(u)) return 2.5; // Fast TVRon mirror (~0.5s via /api/stream-proxy)
  if (isCanaleTvBlockedOnCf(u)) return 3; // CoolTV domains via external referer relay
  return 2; // Fast /api/stream-proxy (~0.1-0.4s: TVR3, Digi24, KanalD, Realitatea CDN, HbbTV, 91.235.*)
}

async function destroyActivePlayers() {
  if (state.shakaWatchdog) {
    clearTimeout(state.shakaWatchdog);
    state.shakaWatchdog = null;
  }
  if (state.mpegtsWatchdog) {
    clearTimeout(state.mpegtsWatchdog);
    state.mpegtsWatchdog = null;
  }
  if (dom.video) {
    dom.video.onplaying = null;
    dom.video.onwaiting = null;
    dom.video.onloadedmetadata = null;
    dom.video.onloadeddata = null;
    dom.video.oncanplay = null;
    dom.video.onerror = null;
  }
  if (state.shaka) {
    const oldShaka = state.shaka;
    state.shaka = null;
    try { await oldShaka.destroy(); } catch (_) {}
  }
  if (state.hls) {
    try { state.hls.destroy(); } catch (_) {}
    state.hls = null;
  }
  if (state.mpegts) {
    try {
      state.mpegts.pause();
      state.mpegts.unload();
      state.mpegts.detachMediaElement();
      state.mpegts.destroy();
    } catch (_) {}
    state.mpegts = null;
  }
  state.activeEngineName = '';
}

function isBrowserHlsUrl(rawUrl) {
  if (!rawUrl) return false;
  return /\.(m3u8|mpd|htm)(\?|$)|\/usergen|^cartoonix:\/\//i.test(rawUrl);
}

function isMpegTsRawUrl(rawUrl) {
  if (!rawUrl) return false;
  if (/rpprod\.hbbtv\.cdn\.cra\.cz/i.test(rawUrl)) return true;
  if (/\.m3u8(\?|$)|\.mpd(\?|$)|\.mp4(\?|$)|\.mp3(\?|$)|\.aac(\?|$)/i.test(rawUrl)) return false;
  return /\/play\/[a-z0-9_-]+(\?|$)|\.ts(\?|$)/i.test(rawUrl);
}

function isMpegTsHbbtvUrl(rawUrl) {
  return isMpegTsRawUrl(rawUrl);
}

function getEffectiveStreams(channel) {
  const list = (channel.streams && channel.streams.length > 0)
    ? channel.streams
    : [{ name: 'Server 1', url: channel.url, resolution: channel.resolution, headers: channel.headers || {} }];
  const hasMpegTs = Boolean(window.mpegts && mpegts.isSupported());
  let hlsOrdered = list;
  if (!channel.is_radio && list.length > 1) {
    const playable = list.filter(s => isBrowserHlsUrl(s.url) || (hasMpegTs && isMpegTsRawUrl(s.url)));
    hlsOrdered = playable.length > 0 ? playable : list;
  }
  const isRemoteHttps = window.location.protocol === 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';
  if (isRemoteHttps && hlsOrdered.length > 1) {
    return [...hlsOrdered].sort((a, b) => getWebStreamTier(a) - getWebStreamTier(b));
  }
  return hlsOrdered;
}

// Resolve Proxy URL
function resolveStreamUrl(channel, streamObj, forceProxy = false) {
  const s = streamObj || ((channel.streams && channel.streams.length > 0) ? channel.streams[0] : null);
  let rawUrl = (s && s.url) ? s.url : channel.url;
  if (!rawUrl) return '';

  const hdrs = (s && s.headers && Object.keys(s.headers).length > 0) ? s.headers : (channel.headers || {});
  let referer = hdrs.Referer || hdrs['http-referrer'] || '';
  if (!referer && isCanaleTvBlockedOnCf(rawUrl)) {
    referer = 'https://canale-tv.net/';
  }

  // Proxy decision
  if (state.proxyMode === 'direct') {
    return rawUrl;
  }

  const isLocalHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  const refSuffix = referer ? `&ref=${encodeURIComponent(referer)}` : '';

  if (state.proxyMode === 'custom' && state.customProxyUrl) {
    const base = state.customProxyUrl.endsWith('=') ? state.customProxyUrl : state.customProxyUrl + '?url=';
    return `${base}${encodeURIComponent(rawUrl)}${refSuffix}`;
  }

  if (!forceProxy && !isLocalHost && isCanaleTvBlockedOnCf(rawUrl)) {
    return `https://rundle.tv/proxy5.php?src=${encodeURIComponent(rawUrl)}`;
  }

  if (!forceProxy && !referer && isCorsDirectCdn(rawUrl) && (state.proxyMode === 'auto' || state.proxyMode === 'relative')) {
    return rawUrl;
  }

  // Relative / Auto: Use relative /api/stream-proxy (includes sslip.io raw-IP bypass & radiozu resolver on Cloudflare Pages)
  if (state.proxyMode === 'relative' || state.proxyMode === 'auto') {
    return `/api/stream-proxy?st=${encodeURIComponent(currentBootSessionToken)}&url=${encodeURIComponent(rawUrl)}${refSuffix}`;
  }

  return rawUrl;
}

function tryPlayVideoWithAutoplayFallback(videoEl) {
  if (!videoEl) return;
  const p = videoEl.play();
  if (p && typeof p.catch === 'function') {
    p.catch((err) => {
      if (err && err.name === 'NotAllowedError' && !videoEl.muted) {
        videoEl.muted = true;
        if (dom.btnMute) dom.btnMute.textContent = '🔇';
        if (dom.osdEpgTitle && dom.osdEpgNow) {
          dom.osdEpgTitle.textContent = '🔇 Sunet oprit de browser — apasă Volum (M) pentru sunet';
          dom.osdEpgNow.classList.remove('hidden');
        }
        videoEl.play().catch(() => {});
      }
    });
  }
}

// Play Channel (non-blocking 48h playback verification for 0ms stream startup)
async function playChannel(channel) {
  if (channel && normalizeCategory(channel.group).includes('adult') && !getParentalPrefs().adult_unlocked) {
    promptWebAdultPin(() => playChannel(channel));
    return;
  }
  const playSeq = ++state.playSeq;
  state.currentChannel = channel;
  localStorage.setItem('flolite_last_channel_id', channel.id);

  if (channel.is_radio) {
    state.lastRadioChannel = channel;
    localStorage.setItem('flolite_last_radio_channel_id', channel.id);
  } else {
    state.lastTvChannel = channel;
    localStorage.setItem('flolite_last_tv_channel_id', channel.id);
  }

  notifyPlaybackStarted();

  // Reset YouTube iframe if active
  if (dom.youtubePlayer) {
    dom.youtubePlayer.src = '';
    dom.youtubePlayer.classList.add('hidden');
  }
  dom.video.classList.remove('hidden');

  dom.spinner.classList.remove('hidden');
  updateDetailsPanel(channel);
  showOsd(channel);
  if (channel._manualFallbackMsg && dom.osdEpgTitle && dom.osdEpgNow) {
    dom.osdEpgTitle.textContent = channel._manualFallbackMsg;
    dom.osdEpgNow.classList.remove('hidden');
    channel._manualFallbackMsg = '';
  }

  // Update active state in list
  document.querySelectorAll('.channel-card').forEach(el => el.classList.remove('active'));
  const card = dom.channelsContainer.querySelector(`.channel-card[data-index="${state.filteredChannels.indexOf(channel)}"]`);
  if (card) card.classList.add('active');

  updateMediaSession(channel);

  if (channel.is_radio) {
    releaseScreenWakeLock();
    dom.radioBackdrop.classList.remove('hidden');
    dom.radioName.textContent = channel.name;
    dom.radioGenre.textContent = channel.group || 'Radio Live HD';
    dom.radioLogo.src = channel.logo || 'logos/discomix.png';
  } else {
    requestScreenWakeLock();
    dom.radioBackdrop.classList.add('hidden');
  }

  // Destroy previous Shaka / HLS / MPEG-TS player & reset HTMLMediaElement cleanly
  await destroyActivePlayers();
  if (state.playSeq !== playSeq || state.currentChannel !== channel) return;
  dom.video.pause();
  dom.video.removeAttribute('src');
  dom.video.load();

  const effStreams = getEffectiveStreams(channel);
  if (typeof channel._activeStreamIdx !== 'number') {
    const savedSrvUrl = localStorage.getItem('flolite_srv_url_' + channel.id);
    if (savedSrvUrl) {
      const savedIdx = effStreams.findIndex(s => s && s.url === savedSrvUrl);
      if (savedIdx >= 0) channel._activeStreamIdx = savedIdx;
    }
  }
  const startStreamIdx = (typeof channel._activeStreamIdx === 'number' && channel._activeStreamIdx < effStreams.length) ? channel._activeStreamIdx : 0;
  const activeStream = effStreams[startStreamIdx];
  const rawUrl = (activeStream && activeStream.url) ? activeStream.url : channel.url;
  const forceProxy = !!channel._forceProxyOnce;
  channel._forceProxyOnce = false;

  // Handle Cartoonix Live 24/7 Channels (live API with deterministic D1 VOD catalog fallback)
  if (rawUrl && (rawUrl.startsWith('cartoonix://') || (channel.group && channel.group.toLowerCase() === 'cartoonix'))) {
    const channelKey = rawUrl.startsWith('cartoonix://') ? rawUrl.replace('cartoonix://', '') : '__all__';
    ensureVodCatalogLoaded().then(() => {
      if (state.playSeq !== playSeq || state.currentChannel !== channel) return;
      let pool = state.cartoonixCatalog || [];
      if (channelKey !== '__all__') {
        const sub = pool.filter(s => s.channel && s.channel.toLowerCase() === channelKey.toLowerCase());
        if (sub.length > 0) pool = sub;
      }
      if (!pool.length) {
        dom.spinner.classList.add('hidden');
        return;
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const show = pool[Math.floor(nowSec / 1200) % pool.length];
      const eps = show.episodes || [];
      if (!eps.length) return;
      const ep = eps[Math.floor(nowSec / 600) % eps.length];
      const streamUrl = 'https://cartoonix.ro/api' + encodeUriPath(ep.video_url);
      const offset = nowSec % 600;
      state.activeEngineName = 'HTML5 VOD Live';
      dom.video.src = streamUrl;
      dom.video.onloadedmetadata = () => {
        if (offset > 0 && dom.video.duration && offset < dom.video.duration) {
          dom.video.currentTime = offset;
        }
      };
      tryPlayVideoWithAutoplayFallback(dom.video);
      dom.spinner.classList.add('hidden');
      dom.btnPlayPause.textContent = '⏸';
      if (dom.osdEpgTitle && show.title) {
        dom.osdEpgTitle.textContent = `${show.title} - ${ep.title || ''}`;
        if (dom.osdEpgNow) dom.osdEpgNow.classList.remove('hidden');
      }
    }).catch(err => {
      console.warn('Cartoonix live fallback error:', err);
      dom.spinner.classList.add('hidden');
    });
    return;
  }

  const streamUrl = resolveStreamUrl(channel, activeStream, forceProxy);
  console.log(`[FloLiteTV] Redare ${channel.name} [S${startStreamIdx + 1}/${effStreams.length}] -> ${streamUrl}`);

  const advanceFallbackStream = () => {
    if (state.playSeq !== playSeq || state.currentChannel !== channel) return;
    // Try /api/stream-proxy once if direct non-AntenaPlay CDN failed (AntenaPlay blocks CF egress with 403)
    if (!forceProxy && streamUrl === rawUrl && state.proxyMode !== 'direct' && !isDirectAntenaPlayNoRef(rawUrl, activeStream) && !isCanaleTvBlockedOnCf(rawUrl)) {
      channel._forceProxyOnce = true;
      channel._activeStreamIdx = startStreamIdx;
      playChannel(channel);
      return;
    }
    const tried = channel._triedStreamsCount || 0;
    if (effStreams.length > 1 && tried < effStreams.length - 1) {
      channel._triedStreamsCount = tried + 1;
      const nextIdx = (startStreamIdx + 1) % effStreams.length;
      if (channel._manualStreamPick) {
        channel._manualStreamPick = false;
        channel._manualFallbackMsg = `Serverul S${startStreamIdx + 1} indisponibil — trec la S${nextIdx + 1}`;
      }
      channel._activeStreamIdx = nextIdx;
      playChannel(channel);
    } else {
      channel._triedStreamsCount = 0;
      channel._manualStreamPick = false;
      dom.spinner.classList.add('hidden');
      if (dom.osdEpgTitle && dom.osdEpgNow) {
        dom.osdEpgTitle.textContent = '⚠ Sursa nu răspunde pe Web — încearcă alt canal sau app TV/Mobile';
        dom.osdEpgNow.classList.remove('hidden');
      }
    }
  };

  const isRelay = streamUrl.includes('/api/stream-proxy');
  const isRundle = streamUrl.includes('rundle.tv');
  const isMpegTs = !channel.is_radio && isMpegTsRawUrl(rawUrl) && window.mpegts && mpegts.isSupported();
  const isAdaptiveStream = !isMpegTs && Boolean(
    rawUrl && (rawUrl.includes('.m3u8') || rawUrl.includes('.mpd') || rawUrl.includes('playlist') || (!channel.is_radio && !rawUrl.includes('.mp4') && !rawUrl.includes('.mp3') && !rawUrl.includes('.aac')))
  );

  const launchMpegTsEngine = () => {
    state.activeEngineName = 'mpegts.js Live TS';
    const mpegtsPlayer = mpegts.createPlayer({
      type: 'mpegts',
      isLive: true,
      url: streamUrl
    }, {
      enableWorker: typeof Worker !== 'undefined',
      enableStashBuffer: true,
      stashInitialSize: 512,
      liveBufferLatencyChasing: true,
      liveBufferLatencyMaxLatency: 4.5,
      liveBufferLatencyMinRemain: 1.2,
      autoCleanupSourceBuffer: true,
      autoCleanupMaxBackwardDuration: 20,
      autoCleanupMinBackwardDuration: 10
    });
    state.mpegts = mpegtsPlayer;
    let mpegtsStarted = false;
    const armMpegtsWatchdog = (ms) => {
      if (state.mpegtsWatchdog) clearTimeout(state.mpegtsWatchdog);
      state.mpegtsWatchdog = setTimeout(() => {
        if (state.playSeq === playSeq && state.mpegts === mpegtsPlayer && state.currentChannel === channel) {
          console.warn('[mpegts.js Watchdog] Flux blocat/lent — comutare automată pe mirror rapid');
          destroyActivePlayers().then(() => advanceFallbackStream());
        }
      }, ms);
    };
    armMpegtsWatchdog(7500);

    dom.video.onplaying = () => {
      if (state.playSeq === playSeq && state.mpegts === mpegtsPlayer) {
        mpegtsStarted = true;
        if (state.mpegtsWatchdog) {
          clearTimeout(state.mpegtsWatchdog);
          state.mpegtsWatchdog = null;
        }
        dom.spinner.classList.add('hidden');
      }
    };
    dom.video.onwaiting = () => {
      if (state.playSeq === playSeq && state.mpegts === mpegtsPlayer && mpegtsStarted) {
        armMpegtsWatchdog(8500);
      }
    };

    mpegtsPlayer.attachMediaElement(dom.video);
    mpegtsPlayer.on(mpegts.Events.ERROR, (errType, errDetail) => {
      console.warn('[mpegts.js Error]', errType, errDetail);
      if (state.playSeq === playSeq && state.mpegts === mpegtsPlayer) {
        destroyActivePlayers().then(() => advanceFallbackStream());
      }
    });
    mpegtsPlayer.on(mpegts.Events.MEDIA_INFO, () => {
      if (state.playSeq !== playSeq || state.mpegts !== mpegtsPlayer) return;
      channel._triedStreamsCount = 0;
      dom.spinner.classList.add('hidden');
      updateWebTrackControls(channel);
    });
    mpegtsPlayer.load();
    tryPlayVideoWithAutoplayFallback(dom.video);
  };

  const launchNativeEngine = () => {
    state.activeEngineName = channel.is_radio ? 'HTML5 Audio (MP3/AAC)' : 'Native HTML5 Video';
    dom.video.src = streamUrl;
    dom.video.onerror = () => {
      if (state.playSeq === playSeq) advanceFallbackStream();
    };
    dom.video.onloadeddata = () => {
      if (state.playSeq === playSeq) {
        channel._triedStreamsCount = 0;
        dom.spinner.classList.add('hidden');
        updateWebTrackControls(channel);
      }
    };
    dom.video.oncanplay = () => {
      if (state.playSeq === playSeq) dom.spinner.classList.add('hidden');
    };
    const p = dom.video.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (state.playSeq === playSeq) {
          channel._triedStreamsCount = 0;
          dom.spinner.classList.add('hidden');
        }
      }).catch((err) => {
        if (err && err.name === 'NotAllowedError') {
          tryPlayVideoWithAutoplayFallback(dom.video);
        } else {
          console.warn('Native play error:', err);
          dom.spinner.classList.add('hidden');
        }
      });
    }
  };

  const launchHlsJsEngine = (reasonTag = '') => {
    if (state.playSeq !== playSeq || state.currentChannel !== channel) return;
    if (!(window.Hls && Hls.isSupported())) {
      if (dom.video && dom.video.canPlayType && dom.video.canPlayType('application/vnd.apple.mpegurl')) {
        launchNativeEngine();
      } else {
        advanceFallbackStream();
      }
      return;
    }
    state.activeEngineName = reasonTag
      ? `HLS.js v${Hls.version || '1.7'} (${reasonTag})`
      : `HLS.js v${Hls.version || '1.7'} (Worker Demuxer)`;

    class AntenaFixLoader extends Hls.DefaultConfig.loader {
      load(context, config, callbacks) {
        const origOnSuccess = callbacks.onSuccess;
        callbacks.onSuccess = (response, stats, ctx, networkDetails) => {
          if (response && typeof response.data === 'string' && response.data.includes('livebalancer02.antenaplay.ro')) {
            response.data = response.data.replace(/https:\/\/livebalancer02\.antenaplay\.ro\//g, 'https://live77cdn2.antenaplay.ro/');
          }
          origOnSuccess(response, stats, ctx, networkDetails);
        };
        super.load(context, config, callbacks);
      }
    }

    const hls = new Hls({
      enableWorker: true,
      pLoader: AntenaFixLoader,
      startFragPrefetch: !isRelay && !isRundle,
      maxBufferLength: (isRelay || isRundle) ? 18 : 25,
      maxMaxBufferLength: 45,
      maxBufferSize: 80 * 1000 * 1000,
      maxBufferHole: 0.8,
      backBufferLength: 20,
      liveSyncDurationCount: (isRelay || isRundle) ? 1 : 2,
      liveMaxLatencyDurationCount: 6,
      liveDurationInfinity: true,
      lowLatencyMode: false,
      manifestLoadingTimeOut: isRundle ? 11000 : (isRelay ? 16000 : 10000),
      manifestLoadingMaxRetry: isRundle ? 2 : (isRelay ? 2 : 3),
      manifestLoadingRetryDelay: 700,
      levelLoadingTimeOut: isRundle ? 11000 : (isRelay ? 16000 : 10000),
      levelLoadingMaxRetry: isRundle ? 2 : (isRelay ? 2 : 3),
      levelLoadingRetryDelay: 700,
      fragLoadingTimeOut: isRundle ? 12000 : (isRelay ? 20000 : 14000),
      fragLoadingMaxRetry: isRundle ? 2 : (isRelay ? 2 : 3),
      fragLoadingRetryDelay: 800,
      nudgeOffset: 0.2,
      nudgeMaxRetry: 10,
      autoStartLoad: true
    });

    state.hls = hls;
    hls.loadSource(streamUrl);
    hls.attachMedia(dom.video);

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      if (state.playSeq !== playSeq || state.hls !== hls) return;
      channel._triedStreamsCount = 0;
      tryPlayVideoWithAutoplayFallback(dom.video);
      dom.spinner.classList.add('hidden');
      updateWebTrackControls(channel);
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, () => {
      if (state.playSeq === playSeq && state.hls === hls) updateWebTrackControls(channel);
    });
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_, data) => {
      if (state.playSeq !== playSeq || state.hls !== hls) return;
      const tracks = (data && data.audioTracks) || hls.audioTracks || [];
      if (tracks.length > 0) {
        const saved = localStorage.getItem('flolite_audio_' + channel.id);
        let targetIdx = saved !== null ? tracks.findIndex((t, i) => String(t.id ?? i) === saved || (t.lang && t.lang === saved)) : -1;
        if (targetIdx < 0) {
          targetIdx = tracks.findIndex(t => /^(ro|ron|rum)$/i.test(t.lang || '') || /rom[aâ]n/i.test(t.name || ''));
        }
        if (targetIdx >= 0 && hls.audioTrack !== targetIdx) hls.audioTrack = targetIdx;
      }
      updateWebTrackControls(channel);
    });
    hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_, data) => {
      if (state.playSeq !== playSeq || state.hls !== hls) return;
      const tracks = (data && data.subtitleTracks) || hls.subtitleTracks || [];
      if (tracks.length > 0) {
        const saved = localStorage.getItem('flolite_sub_' + channel.id);
        if (saved === 'OFF') {
          hls.subtitleTrack = -1;
          hls.subtitleDisplay = false;
        } else if (saved !== null) {
          const idx = tracks.findIndex((t, i) => String(t.id ?? i) === saved || (t.lang && t.lang === saved));
          if (idx >= 0) {
            hls.subtitleTrack = idx;
            hls.subtitleDisplay = true;
          }
        }
      }
      updateWebTrackControls(channel);
    });
    hls.on(Hls.Events.ERROR, (event, data) => {
      if (state.playSeq !== playSeq || state.hls !== hls) return;
      if (data.details && /subtitle/i.test(data.details) && !data.fatal) return;
      if (data.fatal) {
        console.warn('[Hls.js Fatal Error]', data);
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
          return;
        }
        try { hls.destroy(); } catch (_) {}
        if (state.hls === hls) state.hls = null;
        advanceFallbackStream();
      } else if (data.details === 'bufferStalledError') {
        if (dom.video && !dom.video.paused && dom.video.currentTime > 0) {
          dom.video.currentTime += 0.05;
        }
      }
    });
  };

  const launchShakaEngine = async () => {
    if (!state._shakaPolyfilled && window.shaka && shaka.polyfill) {
      try { shaka.polyfill.installAll(); } catch (_) {}
      state._shakaPolyfilled = true;
    }
    const shakaPlayer = new shaka.Player();
    state.shaka = shakaPlayer;
    state.activeEngineName = `Google Shaka Engine v${shaka.Player.version || '5.3'}`;
    let failed = false;
    let started = false;

    const triggerHlsFallback = async (reason) => {
      if (failed || started || state.playSeq !== playSeq || state.shaka !== shakaPlayer) return;
      failed = true;
      console.warn(`[Shaka Fallback -> HLS.js] ${channel.name}: ${reason}`);
      await destroyActivePlayers();
      if (state.playSeq !== playSeq || state.currentChannel !== channel) return;
      launchHlsJsEngine('Fallback din Shaka');
    };

    const retryTimeout = isRundle ? 11000 : (isRelay ? 16000 : 9000);
    const maxAttempts = isRundle ? 2 : 3;
    shakaPlayer.configure({
      streaming: {
        bufferingGoal: (isRelay || isRundle) ? 14 : 22,
        rebufferingGoal: 2,
        bufferBehind: 20,
        ignoreTextStreamFailures: true,
        retryParameters: {
          maxAttempts,
          baseDelay: 500,
          backoffFactor: 1.5,
          fuzzFactor: 0.3,
          timeout: retryTimeout
        }
      },
      manifest: {
        retryParameters: {
          maxAttempts,
          baseDelay: 500,
          backoffFactor: 1.5,
          fuzzFactor: 0.3,
          timeout: retryTimeout
        },
        hls: {
          ignoreTextStreamFailures: true,
          ignoreManifestProgramDateTime: true
        }
      },
      abr: {
        enabled: true
      }
    });

    const net = shakaPlayer.getNetworkingEngine();
    if (net) {
      net.registerRequestFilter((_, request) => {
        if (Array.isArray(request.uris)) {
          request.uris = request.uris.map(u =>
            u.includes('livebalancer02.antenaplay.ro')
              ? u.replace(/https:\/\/livebalancer02\.antenaplay\.ro\//g, 'https://live77cdn2.antenaplay.ro/')
              : u
          );
        }
      });
      net.registerResponseFilter((type, response) => {
        if (type === shaka.net.NetworkingEngine.RequestType.MANIFEST && response && response.data) {
          try {
            const dec = new TextDecoder('utf-8').decode(response.data);
            if (dec.includes('livebalancer02.antenaplay.ro')) {
              const fixed = dec.replace(/https:\/\/livebalancer02\.antenaplay\.ro\//g, 'https://live77cdn2.antenaplay.ro/');
              response.data = new TextEncoder().encode(fixed).buffer;
            }
          } catch (_) {}
        }
      });
    }

    const armShakaStartupWatchdog = (ms) => {
      if (state.shakaWatchdog) clearTimeout(state.shakaWatchdog);
      state.shakaWatchdog = setTimeout(() => {
        if (!started && !failed && state.playSeq === playSeq && state.shaka === shakaPlayer) {
          triggerHlsFallback(`Startup timeout (${Math.round(ms / 1000)}s)`);
        }
      }, ms);
    };
    armShakaStartupWatchdog(isRundle ? 12500 : 8500);

    dom.video.onplaying = () => {
      if (state.playSeq === playSeq && state.shaka === shakaPlayer) {
        started = true;
        channel._triedStreamsCount = 0;
        if (state.shakaWatchdog) {
          clearTimeout(state.shakaWatchdog);
          state.shakaWatchdog = null;
        }
        dom.spinner.classList.add('hidden');
        updateWebTrackControls(channel);
      }
    };

    shakaPlayer.addEventListener('trackschanged', () => {
      if (state.playSeq !== playSeq || state.shaka !== shakaPlayer) return;
      try {
        const auds = shakaPlayer.getAudioTracks ? shakaPlayer.getAudioTracks() : [];
        if (auds.length > 0) {
          const saved = localStorage.getItem('flolite_audio_' + channel.id);
          let match = saved !== null
            ? auds.find((t, i) => String(t.id ?? i) === saved || (t.language && t.language === saved))
            : null;
          if (!match) {
            match = auds.find(t => /^(ro|ron|rum)$/i.test(t.language || '') || /rom[aâ]n/i.test(t.label || ''));
          }
          if (match && !match.active) shakaPlayer.selectAudioTrack(match);
        }
        const texts = shakaPlayer.getTextTracks ? shakaPlayer.getTextTracks() : [];
        if (texts.length > 0) {
          const savedSub = localStorage.getItem('flolite_sub_' + channel.id);
          if (savedSub === 'OFF') {
            shakaPlayer.setTextTrackVisibility(false);
          } else if (savedSub !== null) {
            const subMatch = texts.find((t, i) => String(t.id ?? i) === savedSub || (t.language && t.language === savedSub));
            if (subMatch) {
              shakaPlayer.selectTextTrack(subMatch);
              shakaPlayer.setTextTrackVisibility(true);
            }
          }
        }
      } catch (_) {}
      updateWebTrackControls(channel);
    });

    shakaPlayer.addEventListener('variantchanged', () => {
      if (state.playSeq === playSeq && state.shaka === shakaPlayer) updateWebTrackControls(channel);
    });

    shakaPlayer.addEventListener('error', (evt) => {
      if (state.playSeq !== playSeq || state.shaka !== shakaPlayer) return;
      const detail = evt && evt.detail;
      const isCritical = !detail || detail.severity === 2;
      if (!isCritical) return;
      if (!started) {
        triggerHlsFallback(`Shaka err ${detail ? detail.code : 'unknown'}`);
      } else {
        console.warn('[Shaka Playback Fatal]', detail);
        destroyActivePlayers().then(() => advanceFallbackStream());
      }
    });

    try {
      await shakaPlayer.attach(dom.video);
      if (state.playSeq !== playSeq || state.shaka !== shakaPlayer || failed) return;
      await shakaPlayer.load(streamUrl);
      if (state.playSeq !== playSeq || state.shaka !== shakaPlayer || failed) return;
      channel._triedStreamsCount = 0;
      tryPlayVideoWithAutoplayFallback(dom.video);
      dom.spinner.classList.add('hidden');
      updateWebTrackControls(channel);
    } catch (err) {
      if (err && err.code === 7000) return; // LOAD_INTERRUPTED by rapid zapping
      if (!started) {
        triggerHlsFallback(`Load exception ${err && err.code ? err.code : err && err.message}`);
      } else if (state.playSeq === playSeq && state.shaka === shakaPlayer) {
        await destroyActivePlayers();
        advanceFallbackStream();
      }
    }
  };

  if (isMpegTs) {
    launchMpegTsEngine();
  } else if (isAdaptiveStream && window.shaka && shaka.Player && shaka.Player.isBrowserSupported()) {
    launchShakaEngine();
  } else if (isAdaptiveStream) {
    launchHlsJsEngine();
  } else {
    launchNativeEngine();
  }

  updateWebTrackControls(channel);
  dom.btnPlayPause.textContent = '⏸';
}

function formatTrackLabelWeb(t, idx, kind) {
  const code = (t && (t.lang || t.language || '')).toLowerCase();
  const map = { ro: 'Română', ron: 'Română', rum: 'Română', en: 'Engleză', eng: 'Engleză', hu: 'Maghiară', hun: 'Maghiară', cs: 'Cehă', cze: 'Cehă', ces: 'Cehă', fr: 'Franceză', fre: 'Franceză', fra: 'Franceză', de: 'Germană', ger: 'Germană', deu: 'Germană', es: 'Spaniolă', spa: 'Spaniolă', it: 'Italiană', ita: 'Italiană', ru: 'Rusă', rus: 'Rusă' };
  const langName = map[code] || (code && code !== 'und' ? code.toUpperCase() : '');
  const rawName = (t && (t.name || t.label)) ? String(t.name || t.label).trim() : '';
  if (rawName && langName && !rawName.toLowerCase().includes(langName.toLowerCase())) return `${langName} — ${rawName}`;
  return rawName || langName || `${kind} ${idx + 1}`;
}

function getWebQualityLevels() {
  if (state.shaka && state.shaka.getVariantTracks) {
    const tracks = state.shaka.getVariantTracks() || [];
    const byRes = new Map();
    for (const t of tracks) {
      if (!t.height && !t.bandwidth) continue;
      const key = `${t.height || 0}p`;
      const prev = byRes.get(key);
      if (!prev || (t.bandwidth || 0) > (prev.bandwidth || 0) || t.active) {
        byRes.set(key, t);
      }
    }
    const list = Array.from(byRes.values()).sort((a, b) => (b.height || 0) - (a.height || 0) || (b.bandwidth || 0) - (a.bandwidth || 0));
    const cfg = state.shaka.getConfiguration ? state.shaka.getConfiguration() : null;
    const isAbr = !cfg || !cfg.abr || cfg.abr.enabled !== false;
    return list.map(t => ({
      kind: 'shaka',
      id: t.id,
      track: t,
      height: t.height || 0,
      bandwidth: t.bandwidth || 0,
      active: !isAbr && !!t.active,
      label: `${t.height ? t.height + 'p' : 'Video'}${t.bandwidth ? ' • ' + (t.bandwidth / 1e6).toFixed(1) + ' Mbps' : ''}`
    }));
  }
  if (state.hls && state.hls.levels && state.hls.levels.length > 1) {
    const isAuto = state.hls.autoLevelEnabled !== false && state.hls.currentLevel === -1;
    return state.hls.levels.map((lvl, idx) => ({
      kind: 'hls',
      idx,
      height: lvl.height || 0,
      bandwidth: lvl.bitrate || 0,
      active: !isAuto && state.hls.currentLevel === idx,
      label: `${lvl.height ? lvl.height + 'p' : 'Nivel ' + (idx + 1)}${lvl.bitrate ? ' • ' + (lvl.bitrate / 1e6).toFixed(1) + ' Mbps' : ''}`
    })).sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
  }
  return [];
}

function getWebAudioTracks() {
  if (state.shaka && state.shaka.getAudioTracks) {
    const auds = state.shaka.getAudioTracks() || [];
    if (auds.length > 0) {
      return auds.map((t, i) => ({ idx: i, track: t, label: formatTrackLabelWeb(t, i, 'Audio'), active: !!t.active, kind: 'shaka', lang: t.language || '' }));
    }
  }
  if (state.hls && state.hls.audioTracks && state.hls.audioTracks.length > 0) {
    return state.hls.audioTracks.map((t, i) => ({ idx: i, label: formatTrackLabelWeb(t, i, 'Audio'), active: state.hls.audioTrack === i, kind: 'hls', lang: t.lang || '' }));
  }
  if (dom.video && dom.video.audioTracks && dom.video.audioTracks.length > 0) {
    const out = [];
    for (let i = 0; i < dom.video.audioTracks.length; i++) {
      const t = dom.video.audioTracks[i];
      out.push({ idx: i, label: formatTrackLabelWeb(t, i, 'Audio'), active: !!t.enabled, kind: 'native', lang: t.language || '' });
    }
    return out;
  }
  return [];
}

function getWebSubtitleTracks() {
  if (state.shaka && state.shaka.getTextTracks) {
    const texts = state.shaka.getTextTracks() || [];
    if (texts.length > 0) {
      const visible = state.shaka.isTextTrackVisible ? state.shaka.isTextTrackVisible() : true;
      return texts.map((t, i) => ({ idx: i, track: t, label: formatTrackLabelWeb(t, i, 'Subtitrare'), active: visible && !!t.active, kind: 'shaka', lang: t.language || '' }));
    }
  }
  if (state.hls && state.hls.subtitleTracks && state.hls.subtitleTracks.length > 0) {
    return state.hls.subtitleTracks.map((t, i) => ({ idx: i, label: formatTrackLabelWeb(t, i, 'Subtitrare'), active: state.hls.subtitleTrack === i, kind: 'hls', lang: t.lang || '' }));
  }
  if (dom.video && dom.video.textTracks && dom.video.textTracks.length > 0) {
    const out = [];
    for (let i = 0; i < dom.video.textTracks.length; i++) {
      const t = dom.video.textTracks[i];
      out.push({ idx: i, label: formatTrackLabelWeb(t, i, 'Subtitrare'), active: t.mode === 'showing', kind: 'native', lang: t.language || '' });
    }
    return out;
  }
  return [];
}

function updateWebTrackControls(channel) {
  if (!channel) return;
  const effStreams = getEffectiveStreams(channel);
  const activeSrvIdx = (typeof channel._activeStreamIdx === 'number' && channel._activeStreamIdx < effStreams.length) ? channel._activeStreamIdx : 0;
  if (dom.btnServer) {
    if (!channel.is_radio && effStreams.length > 1) {
      dom.btnServer.classList.remove('hidden');
      const resTag = (effStreams[activeSrvIdx] && effStreams[activeSrvIdx].resolution) || '';
      dom.btnServer.textContent = `S${activeSrvIdx + 1}${resTag ? ' ' + resTag : ''}`;
    } else {
      dom.btnServer.classList.add('hidden');
    }
  }
  if (dom.btnQuality) {
    const quals = !channel.is_radio ? getWebQualityLevels() : [];
    if (quals.length > 1) {
      dom.btnQuality.classList.remove('hidden');
      const manual = quals.find(q => q.active);
      dom.btnQuality.textContent = manual ? `📶 ${manual.height}p` : '📶 Auto';
    } else {
      dom.btnQuality.classList.add('hidden');
    }
  }
  const auds = getWebAudioTracks();
  if (dom.btnAudioTrack) {
    if (!channel.is_radio && auds.length > 0) {
      dom.btnAudioTrack.classList.remove('hidden');
      const act = auds.find(a => a.active);
      dom.btnAudioTrack.textContent = act ? `🎵 ${act.label.split(' ')[0]}` : '🎵 Audio';
    } else {
      dom.btnAudioTrack.classList.add('hidden');
    }
  }
  const subs = getWebSubtitleTracks();
  if (dom.btnSubtitles) {
    if (!channel.is_radio && subs.length > 0) {
      dom.btnSubtitles.classList.remove('hidden');
      const act = subs.find(s => s.active);
      dom.btnSubtitles.textContent = act ? `CC: ${act.label.split(' ')[0]}` : 'CC';
    } else {
      dom.btnSubtitles.classList.add('hidden');
    }
  }
}

function openWebTrackPicker(type) {
  const ch = state.currentChannel;
  if (!ch || !dom.trackPickerMenu || !dom.trackPickerList || !dom.trackPickerTitle) return;
  dom.trackPickerList.innerHTML = '';
  const closeMenu = () => {
    dom.trackPickerMenu.classList.add('hidden');
    if (typeof window.__floliteRefreshControlsTimer === 'function') {
      window.__floliteRefreshControlsTimer();
    }
  };

  if (type === 'server') {
    dom.trackPickerTitle.textContent = '🌐 Server Stream (RO / Rezoluție)';
    const effStreams = getEffectiveStreams(ch);
    const activeIdx = (typeof ch._activeStreamIdx === 'number' && ch._activeStreamIdx < effStreams.length) ? ch._activeStreamIdx : 0;
    effStreams.forEach((s, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'track-picker-item' + (i === activeIdx ? ' active' : '');
      btn.textContent = (i === activeIdx ? '✓ ' : '') + (s.name || `Server ${i + 1}`);
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        ch._activeStreamIdx = i;
        ch._triedStreamsCount = 0;
        ch._forceProxyOnce = false;
        ch._manualStreamPick = true;
        if (s && s.url) localStorage.setItem('flolite_srv_url_' + ch.id, s.url);
        closeMenu();
        playChannel(ch);
      };
      dom.trackPickerList.appendChild(btn);
    });
  } else if (type === 'quality') {
    dom.trackPickerTitle.textContent = '📶 Calitate Video';
    const quals = getWebQualityLevels();
    const isManual = quals.some(q => q.active);
    const autoBtn = document.createElement('button');
    autoBtn.type = 'button';
    autoBtn.className = 'track-picker-item' + (!isManual ? ' active' : '');
    autoBtn.textContent = (!isManual ? '✓ ' : '') + 'Auto (Adaptiv ABR)';
    autoBtn.onclick = (e) => {
      e.stopPropagation();
      if (state.shaka) state.shaka.configure({ abr: { enabled: true } });
      else if (state.hls) state.hls.currentLevel = -1;
      updateWebTrackControls(ch);
      closeMenu();
    };
    dom.trackPickerList.appendChild(autoBtn);
    quals.forEach(q => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'track-picker-item' + (q.active ? ' active' : '');
      btn.textContent = (q.active ? '✓ ' : '') + q.label;
      btn.onclick = (e) => {
        e.stopPropagation();
        if (q.kind === 'shaka' && state.shaka) {
          state.shaka.configure({ abr: { enabled: false } });
          state.shaka.selectVariantTrack(q.track, true);
        } else if (q.kind === 'hls' && state.hls) {
          state.hls.currentLevel = q.idx;
        }
        updateWebTrackControls(ch);
        closeMenu();
      };
      dom.trackPickerList.appendChild(btn);
    });
  } else if (type === 'audio') {
    dom.trackPickerTitle.textContent = '🎵 Alege Pistă Audio';
    const auds = getWebAudioTracks();
    auds.forEach(a => {
      const btn = document.createElement('button');
      btn.className = 'track-picker-item' + (a.active ? ' active' : '');
      btn.textContent = a.label;
      btn.onclick = (e) => {
        e.stopPropagation();
        if (a.kind === 'shaka' && state.shaka) {
          state.shaka.selectAudioTrack(a.track);
        } else if (a.kind === 'hls' && state.hls) {
          state.hls.audioTrack = a.idx;
        } else if (dom.video && dom.video.audioTracks) {
          for (let j = 0; j < dom.video.audioTracks.length; j++) dom.video.audioTracks[j].enabled = (j === a.idx);
        }
        localStorage.setItem('flolite_audio_' + ch.id, a.lang || String(a.idx));
        updateWebTrackControls(ch);
        closeMenu();
      };
      dom.trackPickerList.appendChild(btn);
    });
  } else if (type === 'sub') {
    dom.trackPickerTitle.textContent = '💬 Alege Subtitrare';
    const subs = getWebSubtitleTracks();
    const offBtn = document.createElement('button');
    offBtn.className = 'track-picker-item' + (!subs.some(s => s.active) ? ' active' : '');
    offBtn.textContent = 'Dezactivat';
    offBtn.onclick = (e) => {
      e.stopPropagation();
      if (state.shaka && state.shaka.setTextTrackVisibility) state.shaka.setTextTrackVisibility(false);
      if (state.hls) { state.hls.subtitleTrack = -1; state.hls.subtitleDisplay = false; }
      if (dom.video && dom.video.textTracks) {
        for (let j = 0; j < dom.video.textTracks.length; j++) dom.video.textTracks[j].mode = 'disabled';
      }
      localStorage.setItem('flolite_sub_' + ch.id, 'OFF');
      updateWebTrackControls(ch);
      closeMenu();
    };
    dom.trackPickerList.appendChild(offBtn);
    subs.forEach(s => {
      const btn = document.createElement('button');
      btn.className = 'track-picker-item' + (s.active ? ' active' : '');
      btn.textContent = s.label;
      btn.onclick = (e) => {
        e.stopPropagation();
        if (s.kind === 'shaka' && state.shaka) {
          state.shaka.selectTextTrack(s.track);
          state.shaka.setTextTrackVisibility(true);
        } else if (s.kind === 'hls' && state.hls) {
          state.hls.subtitleTrack = s.idx;
          state.hls.subtitleDisplay = true;
        } else if (dom.video && dom.video.textTracks) {
          for (let j = 0; j < dom.video.textTracks.length; j++) dom.video.textTracks[j].mode = (j === s.idx ? 'showing' : 'disabled');
        }
        localStorage.setItem('flolite_sub_' + ch.id, s.lang || String(s.idx));
        updateWebTrackControls(ch);
        closeMenu();
      };
      dom.trackPickerList.appendChild(btn);
    });
  }
  dom.trackPickerMenu.classList.remove('hidden');
}

// OSD Banner Display
function showOsd(channel) {
  const idx = state.filteredChannels.indexOf(channel);
  dom.osdNum.textContent = (idx >= 0 ? idx + 1 : 1);
  dom.osdName.textContent = channel.name;
  dom.osdGroup.textContent = channel.group || 'Live';
  dom.osdRes.textContent = (channel.resolution || (channel.is_radio ? 'RADIO' : 'HD')).toUpperCase();
  dom.osdLogo.src = channel.logo || (channel.is_radio ? 'logos/discomix.png' : 'logos/acasa4k.png');

  // EPG
  if (!channel.is_radio && channel.epg_id && state.epg[channel.epg_id]) {
    const p = getCurrentEpg(channel.epg_id);
    if (p) {
      dom.osdEpgTitle.textContent = p.title;
      dom.osdEpgTime.textContent = `${formatTime(p.start)} - ${formatTime(p.stop)}`;
      dom.osdEpgNow.classList.remove('hidden');
      dom.osdProgressBar.classList.remove('hidden');
      const progress = getProgressPercent(p.start, p.stop);
      dom.osdProgressFill.style.width = `${progress}%`;
    } else {
      dom.osdEpgNow.classList.add('hidden');
      dom.osdProgressBar.classList.add('hidden');
    }
  } else {
    dom.osdEpgNow.classList.add('hidden');
    dom.osdProgressBar.classList.add('hidden');
  }

  dom.osdBanner.classList.remove('hidden');
  if (state.osdTimeout) clearTimeout(state.osdTimeout);
  state.osdTimeout = setTimeout(() => {
    dom.osdBanner.classList.add('hidden');
  }, 5000);
}

// Details Panel & EPG Update
function updateDetailsPanel(channel) {
  dom.detailName.textContent = channel.name;
  dom.detailSub.textContent = `${channel.group || 'Live'} • Canal ${state.filteredChannels.indexOf(channel) + 1}`;
  dom.detailLogo.src = channel.logo || (channel.is_radio ? 'logos/discomix.png' : 'logos/acasa4k.png');
  dom.badgeTechRes.textContent = (channel.resolution || 'HD').toUpperCase();
  dom.pillChannel.textContent = `${channel.name} (${channel.group || 'Live'})`;

  updateLiveEpgUI();
}

function updateLiveEpgUI() {
  if (!state.currentChannel) return;
  const c = state.currentChannel;

  if (!c.is_radio && c.epg_id && state.epg[c.epg_id]) {
    const p = getCurrentEpg(c.epg_id);
    const nextP = getNextEpg(c.epg_id);

    if (p) {
      dom.epgLiveTime.textContent = `${formatTime(p.start)} - ${formatTime(p.stop)}`;
      dom.epgLiveTitle.textContent = p.title;
      dom.epgLiveSynopsis.textContent = p.desc || 'Emisiune în direct';
      const pct = getProgressPercent(p.start, p.stop);
      dom.epgMeterFill.style.width = `${pct}%`;

      if (dom.epgNextItem && nextP) {
        dom.epgNextItem.classList.remove('hidden');
        dom.epgNextTime.textContent = `${formatTime(nextP.start)} - ${formatTime(nextP.stop)}`;
        dom.epgNextTitle.textContent = nextP.title;
      } else if (dom.epgNextItem) {
        dom.epgNextItem.classList.add('hidden');
      }
      return;
    }
  }

  dom.epgLiveTime.textContent = 'LIVE';
  dom.epgLiveTitle.textContent = c.is_radio ? 'Emisie Radio Live Hi-Fi' : 'Transmisiune TV Live HD';
  dom.epgLiveSynopsis.textContent = c.is_radio ? 'Stream audio de înaltă fidelitate' : 'Program TV în direct';
  dom.epgMeterFill.style.width = '100%';
  if (dom.epgNextItem) dom.epgNextItem.classList.add('hidden');
}

// EPG Helpers
function getCurrentEpg(epgId) {
  const list = state.epg[epgId];
  if (!list || list.length === 0) return null;
  const now = Date.now();
  return list.find(p => p.start <= now && p.stop > now) || null;
}

function getNextEpg(epgId) {
  const list = state.epg[epgId];
  if (!list || list.length === 0) return null;
  const now = Date.now();
  let closest = null;
  for (const p of list) {
    if (p.start >= now) {
      if (!closest || p.start < closest.start) {
        closest = p;
      }
    }
  }
  return closest;
}

function formatTime(timestamp) {
  const d = new Date(timestamp);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getProgressPercent(start, stop) {
  const now = Date.now();
  const total = stop - start;
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round(((now - start) / total) * 100)));
}

// Parse XMLTV date string e.g. "20261107221500 +0200" or "20261107201500 +0000"
function parseXmltvTimestamp(str) {
  if (!str || str.length < 14) return 0;
  const cleaned = str.trim();
  const y = cleaned.substring(0, 4);
  const m = cleaned.substring(4, 6);
  const d = cleaned.substring(6, 8);
  const h = cleaned.substring(8, 10);
  const min = cleaned.substring(10, 12);
  const s = cleaned.substring(12, 14);

  let tz = '+00:00';
  if (cleaned.length >= 20) {
    const rawTz = cleaned.substring(15, 20);
    tz = rawTz.substring(0, 3) + ':' + rawTz.substring(3, 5);
  }
  const iso = `${y}-${m}-${d}T${h}:${min}:${s}${tz}`;
  const parsed = Date.parse(iso);
  return isNaN(parsed) ? 0 : parsed;
}

// Background Network EPG Sync (uses gzip DecompressionStream & /proxy)
let _epgSyncPromise = null;

async function syncEpgFromNetwork() {
  if (_epgSyncPromise) return _epgSyncPromise;
  _epgSyncPromise = (async () => {
  try {
    const lastSync = parseInt(localStorage.getItem('flolite_epg_timestamp') || '0', 10);
    const now = Date.now();
    // Re-sync if older than 12 hours or empty
    if (now - lastSync < 12 * 3600 * 1000 && Object.keys(state.epg).length > 20) {
      return;
    }

    if (!window.DecompressionStream) {
      return;
    }

    const rawEpgUrl = 'https://epgshare01.online/epgshare01/epg_ripper_RO1.xml.gz';
    const proxyEpgUrl = resolveStreamUrl({ url: rawEpgUrl, headers: { Referer: 'https://epgshare01.online/' } });

    console.log('[FloLite EPG] Sincronizare ghid electronic în fundal...');
    const res = await fetch(proxyEpgUrl);
    if (!res.ok || !res.body) return;

    const ds = new DecompressionStream('gzip');
    const decompressedStream = res.body.pipeThrough(ds);
    const xmlText = await new Response(decompressedStream).text();

    const targetIds = new Set(state.tvChannels.map(c => c.epg_id).filter(Boolean));
    const newEpg = {};
    const minTime = now - (6 * 3600 * 1000);
    const maxTime = now + (48 * 3600 * 1000);

    const progRegex = /<programme\s+([^>]+)>([\s\S]*?)<\/programme>/g;
    const decodeXml = (str) => str
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
    let match;
    let count = 0;

    while ((match = progRegex.exec(xmlText)) !== null) {
      const attrs = match[1];
      const chM = attrs.match(/\bchannel="([^"]+)"/);
      if (!chM) continue;
      const chId = chM[1];
      if (!targetIds.has(chId)) continue;

      const startM = attrs.match(/\bstart="([^"]+)"/);
      const stopM = attrs.match(/\bstop="([^"]+)"/);
      if (!startM || !stopM) continue;

      const s = parseXmltvTimestamp(startM[1]);
      const e = parseXmltvTimestamp(stopM[1]);

      if (e >= minTime && s <= maxTime) {
        const inner = match[2];
        const titleM = inner.match(/<title[^>]*>([\s\S]*?)<\/title>/);
        const descM = inner.match(/<desc[^>]*>([\s\S]*?)<\/desc>/);
        const title = titleM ? decodeXml(titleM[1].replace(/<[^>]+>/g, '').trim()) : '';
        const desc = descM ? decodeXml(descM[1].replace(/<[^>]+>/g, '').trim()) : '';

        if (!newEpg[chId]) newEpg[chId] = [];
        newEpg[chId].push({ start: s, stop: e, title, desc });
        count++;
      }
    }

    if (Object.keys(newEpg).length > 20) {
      for (const cid in newEpg) {
        newEpg[cid].sort((a, b) => a.start - b.start);
      }
      // Preserve custom/curated channels (e.g., Voyo.Sport.1.ro) not in epgshare01 when they still have active/future items
      if (state.epg) {
        for (const cid of Object.keys(state.epg)) {
          if (!newEpg[cid] && Array.isArray(state.epg[cid])) {
            const activeItems = state.epg[cid].filter(p => p.stop > minTime && p.start <= maxTime);
            if (activeItems.length > 0) {
              newEpg[cid] = activeItems;
            }
          }
        }
      }
      state.epg = newEpg;
      try {
        localStorage.setItem('flolite_epg_cache', JSON.stringify(newEpg));
        localStorage.setItem('flolite_epg_timestamp', now.toString());
      } catch (storageErr) {
        console.warn('LocalStorage limit reached for EPG cache');
      }
      console.log(`[FloLite EPG] Actualizat cu succes: ${Object.keys(newEpg).length} canale, ${count} emisiuni.`);

      // Update UI
      updateLiveEpgUI();
      filterAndRenderChannels();
      if (state.currentChannel) showOsd(state.currentChannel);
      if (dom.epgModal && !dom.epgModal.classList.contains('hidden')) {
        const sel = epgGuideState.selectedChannel;
        const selHasData = sel && sel.epg_id && Array.isArray(state.epg[sel.epg_id]) && state.epg[sel.epg_id].length > 0;
        if (!selHasData) {
          epgGuideState.selectedChannel =
            state.channels.find(c => !c.is_radio && c.epg_id && getCurrentEpg(c.epg_id)) ||
            state.channels.find(c => !c.is_radio && c.epg_id && state.epg[c.epg_id] && state.epg[c.epg_id].length > 0) ||
            sel;
        }
        updateEpgSyncBadge();
        renderEpgChannels();
        renderEpgSchedule();
      }
    }
  } catch (err) {
    console.warn('[FloLite EPG] Eroare sync fundal (non-fatal):', err);
  } finally {
    _epgSyncPromise = null;
  }
  })();
  return _epgSyncPromise;
}

// Aspect Ratio Modes (Fit Original, Fill Screen, 16:9 Standard, 4:3 Retro, Zoom Crop)
const ASPECT_MODES = [
  { id: 'contain', label: 'Adaptat (Original Fit)', class: '' },
  { id: 'fill', label: 'Umplere Ecran (Fără tăiere)', class: 'aspect-fill' },
  { id: '16:9', label: 'Format TV 16:9', class: 'aspect-16-9' },
  { id: '4:3', label: 'Format Clasic 4:3', class: 'aspect-4-3' },
  { id: 'cover', label: 'Zoom Decupat (Crop sus/jos)', class: 'aspect-cover' }
];

function applyAspectRatio(modeId, showToast = true) {
  const mode = ASPECT_MODES.find(m => m.id === modeId) || ASPECT_MODES[0];
  state.aspectRatio = mode.id;
  localStorage.setItem('flolite_aspect_ratio', mode.id);

  ASPECT_MODES.forEach(m => {
    if (m.class) dom.video.classList.remove(m.class);
  });
  if (mode.class) {
    dom.video.classList.add(mode.class);
  }

  if (showToast && dom.aspectToast) {
    dom.aspectToast.textContent = `Raport: ${mode.label}`;
    dom.aspectToast.classList.remove('hidden');
    clearTimeout(state.aspectToastTimeout);
    state.aspectToastTimeout = setTimeout(() => {
      dom.aspectToast.classList.add('hidden');
    }, 2200);
  }

  if (state.isStatsVisible) {
    updateStatsHUD();
  }
}

function cycleAspectRatio() {
  const currentIdx = ASPECT_MODES.findIndex(m => m.id === state.aspectRatio);
  const nextIdx = (currentIdx + 1) % ASPECT_MODES.length;
  applyAspectRatio(ASPECT_MODES[nextIdx].id, true);
}

// Stats for Nerds (Statistici pentru pasionați) HUD
function toggleStatsHUD() {
  state.isStatsVisible = !state.isStatsVisible;
  if (dom.statsOverlay) {
    dom.statsOverlay.classList.toggle('hidden', !state.isStatsVisible);
  }
  if (state.isStatsVisible) {
    updateStatsHUD();
    clearInterval(state.statsInterval);
    state.statsInterval = setInterval(updateStatsHUD, 1000);
  } else {
    clearInterval(state.statsInterval);
    state.statsInterval = null;
  }
}

function updateStatsHUD() {
  if (!state.isStatsVisible) return;

  const c = state.currentChannel;
  if (dom.statChannel) {
    dom.statChannel.textContent = c ? `${c.name} [${c.group || 'Live'}]` : 'Niciun canal activ';
  }

  if (dom.statEngine) {
    if (c && c.is_radio) {
      dom.statEngine.textContent = 'HTML5 Audio (MP3/AAC Stream)';
    } else if (state.activeEngineName) {
      dom.statEngine.textContent = state.activeEngineName;
    } else if (state.shaka) {
      dom.statEngine.textContent = `Google Shaka Engine v${window.shaka && shaka.Player ? shaka.Player.version : '5.3'}`;
    } else if (state.hls) {
      dom.statEngine.textContent = `HLS.js v${window.Hls && Hls.version ? Hls.version : '1.7'} (Worker Demuxer)`;
    } else {
      dom.statEngine.textContent = 'Native HTML5 Video Engine';
    }
  }

  const vw = dom.video.videoWidth;
  const vh = dom.video.videoHeight;
  if (dom.statResolution) {
    if (vw && vh) {
      dom.statResolution.textContent = `${vw} x ${vh}`;
    } else {
      dom.statResolution.textContent = c && c.is_radio ? 'Audio Only (Flux Radio)' : (c && c.resolution ? `${c.resolution.toUpperCase()} (Negociere)` : '--');
    }
  }

  if (dom.statViewport) {
    const rect = dom.video.getBoundingClientRect();
    dom.statViewport.textContent = `${Math.round(rect.width)} x ${Math.round(rect.height)} px`;
  }

  if (dom.statAspect) {
    const curMode = ASPECT_MODES.find(m => m.id === state.aspectRatio);
    dom.statAspect.textContent = curMode ? curMode.label : 'Adaptat (Original Fit)';
  }

  // Buffer health ahead
  if (dom.statBuffer) {
    if (dom.video.buffered && dom.video.buffered.length > 0) {
      const ct = dom.video.currentTime;
      let bufferAhead = 0;
      for (let i = 0; i < dom.video.buffered.length; i++) {
        if (dom.video.buffered.start(i) <= ct && ct <= dom.video.buffered.end(i)) {
          bufferAhead = dom.video.buffered.end(i) - ct;
          break;
        }
      }
      dom.statBuffer.textContent = `${bufferAhead.toFixed(1)} s`;
    } else {
      dom.statBuffer.textContent = '0.0 s';
    }
  }

  // Bitrate & Quality
  if (dom.statBitrate) {
    if (state.shaka && state.shaka.getVariantTracks) {
      const act = (state.shaka.getVariantTracks() || []).find(t => t.active);
      const kbps = act && act.bandwidth ? Math.round(act.bandwidth / 1000) : 0;
      dom.statBitrate.textContent = act
        ? `${act.height ? act.height + 'p @ ' : ''}${kbps > 0 ? kbps + ' kbps' : 'Auto'}${act.videoCodec ? ' (' + act.videoCodec.split('.')[0] + ')' : ''}`
        : 'Shaka ABR Auto';
    } else if (state.hls && state.hls.levels && state.hls.currentLevel >= 0) {
      const lvl = state.hls.levels[state.hls.currentLevel];
      const kbps = lvl && lvl.bitrate ? Math.round(lvl.bitrate / 1000) : 0;
      dom.statBitrate.textContent = `${lvl.height || ''}p @ ${kbps > 0 ? kbps + ' kbps' : 'Auto'}`;
    } else if (c && c.is_radio) {
      dom.statBitrate.textContent = '128 - 320 kbps (HQ Audio)';
    } else {
      dom.statBitrate.textContent = 'Auto / Direct Source';
    }
  }

  // Dropped video frames
  if (dom.statFrames) {
    if (dom.video.getVideoPlaybackQuality) {
      const q = dom.video.getVideoPlaybackQuality();
      const dropped = q.droppedVideoFrames || 0;
      const total = q.totalVideoFrames || 0;
      const pct = total > 0 ? ((dropped / total) * 100).toFixed(1) : 0;
      dom.statFrames.textContent = `${dropped} / ${total} (${pct}%)`;
    } else if (dom.video.webkitDroppedFrameCount !== undefined) {
      dom.statFrames.textContent = `${dom.video.webkitDroppedFrameCount} dropped`;
    } else {
      dom.statFrames.textContent = '0 / 0 (0%)';
    }
  }

  // Network / Proxy
  if (dom.statNetwork) {
    if (state.proxyMode === 'direct') {
      dom.statNetwork.textContent = 'Conexiune Directă (CORS permis)';
    } else if (state.proxyMode === 'custom') {
      dom.statNetwork.textContent = 'Custom Proxy Worker';
    } else {
      dom.statNetwork.textContent = 'Cloudflare Edge Function (/proxy)';
    }
  }

  // Audio level
  if (dom.statAudio) {
    const pct = Math.round(dom.video.volume * 100);
    dom.statAudio.textContent = dom.video.muted ? '0% (Muted)' : `${pct}%`;
  }
}

// UI Event Listeners
function setupEventListeners() {
  dom.btnModeTv.addEventListener('click', () => switchMode('tv'));
  if (dom.btnModeMovies) dom.btnModeMovies.addEventListener('click', () => switchMode('movies'));
  dom.btnModeRadio.addEventListener('click', () => switchMode('radio'));
  if (dom.btnModeVod) {
    dom.btnModeVod.addEventListener('click', () => switchMode('vod'));
  }
  if (dom.btnPlayerMore) {
    dom.btnPlayerMore.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePlayerMoreMenu();
    });
  }
  if (dom.btnClosePlayerMore) {
    dom.btnClosePlayerMore.addEventListener('click', () => {
      if (dom.playerMoreMenu) dom.playerMoreMenu.classList.add('hidden');
    });
  }

  if (dom.tabVodCartoonix) {
    dom.tabVodCartoonix.addEventListener('click', () => {
      state.activeVodPlatform = 'cartoonix';
      state.currentVodCategory = 'Toate';
      renderVodUI();
    });
  }

  if (dom.tabVodCinepub) {
    dom.tabVodCinepub.addEventListener('click', () => {
      state.activeVodPlatform = 'cinepub';
      state.currentVodCategory = 'Toate';
      renderVodUI();
    });
  }

  if (dom.tabVodCinemaraton) {
    dom.tabVodCinemaraton.addEventListener('click', () => {
      state.activeVodPlatform = 'cinemaraton';
      state.currentVodCategory = 'Toate Filmele';
      renderVodUI();
    });
  }

  if (dom.btnVodBackCatalog) {
    dom.btnVodBackCatalog.addEventListener('click', closeVodPlayer);
  }

  if (dom.btnVodClosePlayer) {
    dom.btnVodClosePlayer.addEventListener('click', closeVodPlayer);
  }

  if (dom.btnVodPrevEp) {
    dom.btnVodPrevEp.addEventListener('click', playPreviousVodEpisode);
  }

  if (dom.btnVodNextEp) {
    dom.btnVodNextEp.addEventListener('click', playNextVodEpisode);
  }

  const btnReport = document.getElementById('btn-report-channel');
  if (btnReport) {
    btnReport.addEventListener('click', async () => {
      const ch = state.currentChannel;
      if (!ch) return;
      const eff = getEffectiveStreams(ch);
      const idx = typeof ch._activeStreamIdx === 'number' ? ch._activeStreamIdx : 0;
      const streamUrl = (eff[idx] && eff[idx].url) || ch.url || '';
      btnReport.disabled = true;
      try {
        await fetch('/api/report/channel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            session_token: currentBootSessionToken,
            device_id: getOrCreateWebDeviceId(),
            platform: 'web',
            channel_id: ch.id || '',
            channel_name: ch.name || 'Canal necunoscut',
            stream_url: streamUrl,
            reason: 'Raportat din player Web',
          }),
        });
        if (dom.aspectToast) {
          dom.aspectToast.textContent = `⚠ Canal raportat: ${ch.name}`;
          dom.aspectToast.classList.remove('hidden');
          clearTimeout(state.aspectToastTimeout);
          state.aspectToastTimeout = setTimeout(() => dom.aspectToast.classList.add('hidden'), 2600);
        }
      } catch {}
      btnReport.disabled = false;
    });
  }

  if (dom.btnScrollToPlayer) {
    dom.btnScrollToPlayer.addEventListener('click', () => {
      if (dom.playerSection) {
        dom.playerSection.scrollIntoView({ behavior: 'smooth' });
      }
    });
  }

  if (dom.vodSearchInput) {
    dom.vodSearchInput.addEventListener('input', (e) => {
      state.vodSearchQuery = e.target.value;
      if (dom.searchInput) dom.searchInput.value = e.target.value;
      if (dom.btnClearVodSearch) {
        dom.btnClearVodSearch.classList.toggle('hidden', !state.vodSearchQuery);
      }
      dom.btnClearSearch.classList.toggle('hidden', !state.vodSearchQuery);
      renderVodGrid();
    });
  }

  if (dom.btnClearVodSearch) {
    dom.btnClearVodSearch.addEventListener('click', () => {
      state.vodSearchQuery = '';
      dom.vodSearchInput.value = '';
      if (dom.searchInput) dom.searchInput.value = '';
      dom.btnClearVodSearch.classList.add('hidden');
      dom.btnClearSearch.classList.add('hidden');
      renderVodGrid();
    });
  }

  if (dom.btnCloseVodModal) {
    dom.btnCloseVodModal.addEventListener('click', closeVodModal);
  }

  if (dom.vodModal) {
    dom.vodModal.addEventListener('click', (e) => {
      if (e.target === dom.vodModal) closeVodModal();
    });
  }

  dom.searchInput.addEventListener('input', (e) => {
    if (state.currentMode === 'vod') {
      state.vodSearchQuery = e.target.value;
      if (dom.vodSearchInput) dom.vodSearchInput.value = e.target.value;
      if (dom.btnClearVodSearch) dom.btnClearVodSearch.classList.toggle('hidden', !state.vodSearchQuery);
      dom.btnClearSearch.classList.toggle('hidden', !state.vodSearchQuery);
      renderVodGrid();
      return;
    }
    state.searchQuery = e.target.value;
    dom.btnClearSearch.classList.toggle('hidden', !state.searchQuery);
    filterAndRenderChannels();
  });

  dom.btnClearSearch.addEventListener('click', () => {
    if (state.currentMode === 'vod') {
      state.vodSearchQuery = '';
      dom.searchInput.value = '';
      if (dom.vodSearchInput) dom.vodSearchInput.value = '';
      dom.btnClearSearch.classList.add('hidden');
      if (dom.btnClearVodSearch) dom.btnClearVodSearch.classList.add('hidden');
      renderVodGrid();
      return;
    }
    state.searchQuery = '';
    dom.searchInput.value = '';
    dom.btnClearSearch.classList.add('hidden');
    filterAndRenderChannels();
  });

  // Controls Tap/Click Toggle & Auto-Hide on Mobile/Desktop (incl. Fullscreen)
  let controlsTimer = null;
  let controlsVisible = false;
  let lastToggleTime = 0;
  let lastClickHideAt = 0;
  let lastMousePos = { x: -1, y: -1 };

  function showControls(autoHide = true) {
    controlsVisible = true;
    if (dom.playerControlsBar) dom.playerControlsBar.classList.add('visible');
    if (dom.playerWrapper) dom.playerWrapper.classList.add('show-controls');
    clearTimeout(controlsTimer);
    const pickerOpen = dom.trackPickerMenu && !dom.trackPickerMenu.classList.contains('hidden');
    if (autoHide && !dom.video.paused && !pickerOpen) {
      controlsTimer = setTimeout(hideControls, 3500);
    }
  }

  function hideControls() {
    controlsVisible = false;
    if (dom.playerControlsBar) dom.playerControlsBar.classList.remove('visible');
    if (dom.playerWrapper) dom.playerWrapper.classList.remove('show-controls');
    if (dom.trackPickerMenu) dom.trackPickerMenu.classList.add('hidden');
    if (document.activeElement && dom.playerWrapper && dom.playerWrapper.contains(document.activeElement)) {
      if (typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    }
    clearTimeout(controlsTimer);
  }

  function toggleControls() {
    const now = Date.now();
    if (now - lastToggleTime < 250) return;
    lastToggleTime = now;

    if (controlsVisible) {
      lastClickHideAt = now;
      hideControls();
    } else {
      showControls(true);
    }
  }

  // Expose helper so closing track picker or changing tracks restarts auto-hide cleanly
  window.__floliteRefreshControlsTimer = () => {
    if (controlsVisible) showControls(true);
  };

  // Tap or click on player background to toggle controls
  dom.playerWrapper.addEventListener('click', (e) => {
    if (
      e.target.closest('.player-controls-bar') ||
      e.target.closest('.track-picker-menu') ||
      e.target.closest('.modal') ||
      e.target.closest('.stats-overlay')
    ) {
      return;
    }
    toggleControls();
  });

  // Wake controls on real mouse movement (works across desktop mice, touch-laptops, and headless), ignoring touch synthetic moves
  dom.playerWrapper.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const dx = Math.abs(e.clientX - lastMousePos.x);
    const dy = Math.abs(e.clientY - lastMousePos.y);
    lastMousePos = { x: e.clientX, y: e.clientY };
    if (dx < 3 && dy < 3) return;
    if (Date.now() - lastClickHideAt < 450) return;
    showControls(true);
  });

  dom.playerWrapper.addEventListener('mouseleave', () => {
    if (!dom.video.paused) {
      hideControls();
    }
  });

  dom.btnPlayPause.addEventListener('click', () => {
    if (dom.video.paused) {
      dom.video.play();
      dom.btnPlayPause.textContent = '⏸';
      showControls(true);
    } else {
      dom.video.pause();
      dom.btnPlayPause.textContent = '▶';
      showControls(false);
    }
  });

  dom.btnPrev.addEventListener('click', playPreviousChannel);
  dom.btnNext.addEventListener('click', playNextChannel);

  // Volume & Mute Sync
  let lastVolume = 1;

  dom.volumeSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    dom.video.volume = val;
    if (val === 0) {
      dom.video.muted = true;
      dom.btnMute.textContent = '🔇';
    } else {
      dom.video.muted = false;
      lastVolume = val;
      dom.btnMute.textContent = '🔊';
    }
  });

  dom.btnMute.addEventListener('click', () => {
    if (dom.video.muted || dom.video.volume === 0) {
      dom.video.muted = false;
      const restore = (lastVolume > 0) ? lastVolume : 1;
      dom.video.volume = restore;
      dom.volumeSlider.value = restore;
      dom.btnMute.textContent = '🔊';
    } else {
      lastVolume = dom.video.volume > 0 ? dom.video.volume : (lastVolume || 1);
      dom.video.muted = true;
      dom.volumeSlider.value = 0;
      dom.btnMute.textContent = '🔇';
    }
  });

  dom.btnFullscreen.addEventListener('click', () => {
    dom.btnFullscreen.blur();
    if (!document.fullscreenElement) {
      dom.playerWrapper.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });

  const handleFullscreenChange = () => {
    if (dom.btnFullscreen) dom.btnFullscreen.blur();
    if (document.fullscreenElement === dom.playerWrapper) {
      showControls(true);
    } else if (!dom.video.paused) {
      showControls(true);
    }
  };
  document.addEventListener('fullscreenchange', handleFullscreenChange);
  document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

  dom.btnPip.addEventListener('click', async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await dom.video.requestPictureInPicture();
      } else if (dom.video.webkitSupportsPresentationMode && typeof dom.video.webkitSetPresentationMode === 'function') {
        dom.video.webkitSetPresentationMode(dom.video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
      }
    } catch (e) {
      console.warn('PiP error:', e);
    }
  });

  if (dom.btnAspect) {
    dom.btnAspect.addEventListener('click', (e) => {
      e.stopPropagation();
      cycleAspectRatio();
    });
  }

  if (dom.btnCloseTrackPicker) {
    dom.btnCloseTrackPicker.addEventListener('click', (e) => {
      e.stopPropagation();
      if (dom.trackPickerMenu) dom.trackPickerMenu.classList.add('hidden');
      if (typeof window.__floliteRefreshControlsTimer === 'function') {
        window.__floliteRefreshControlsTimer();
      }
    });
  }
  if (dom.btnServer) {
    dom.btnServer.addEventListener('click', (e) => {
      e.stopPropagation();
      openWebTrackPicker('server');
    });
  }
  if (dom.btnQuality) {
    dom.btnQuality.addEventListener('click', (e) => {
      e.stopPropagation();
      openWebTrackPicker('quality');
    });
  }
  if (dom.btnAudioTrack) {
    dom.btnAudioTrack.addEventListener('click', (e) => {
      e.stopPropagation();
      openWebTrackPicker('audio');
    });
  }
  if (dom.btnSubtitles) {
    dom.btnSubtitles.addEventListener('click', (e) => {
      e.stopPropagation();
      openWebTrackPicker('sub');
    });
  }
  document.addEventListener('click', () => {
    if (dom.trackPickerMenu) dom.trackPickerMenu.classList.add('hidden');
  });

  if (dom.btnStats) {
    dom.btnStats.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleStatsHUD();
    });
  }

  if (dom.btnCloseStats) {
    dom.btnCloseStats.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleStatsHUD();
    });
  }

  dom.video.addEventListener('waiting', () => dom.spinner.classList.remove('hidden'));
  dom.video.addEventListener('canplay', () => dom.spinner.classList.add('hidden'));
  dom.video.addEventListener('playing', () => {
    dom.spinner.classList.add('hidden');
    dom.btnPlayPause.textContent = '⏸';
    showControls(true);
  });
  dom.video.addEventListener('play', () => {
    dom.btnPlayPause.textContent = '⏸';
    showControls(true);
    if (state.currentChannel && !state.currentChannel.is_radio) {
      requestScreenWakeLock();
    }
  });
  dom.video.addEventListener('pause', () => {
    dom.btnPlayPause.textContent = '▶';
    showControls(false);
    releaseScreenWakeLock();
  });
  dom.video.addEventListener('ended', () => {
    dom.btnPlayPause.textContent = '▶';
    showControls(false);
    releaseScreenWakeLock();
    // Auto-play next Cartoonix VOD episode with Netflix-style "Are you still watching?" guard
    if (state.currentMode === 'vod' && state.currentVodShow && Array.isArray(state.currentVodShow.episodes) && state.currentVodEpisode) {
      const eps = state.currentVodShow.episodes;
      const curIdx = eps.findIndex(e => Number(e.number) === Number(state.currentVodEpisode.number));
      if (curIdx >= 0 && curIdx + 1 < eps.length) {
        const nextEp = eps[curIdx + 1];
        vodConsecutiveAutoEps++;
        if (vodConsecutiveAutoEps >= 3) {
          showStillWatchingPrompt(
            `Ai urmărit 3 episoade la rând din „${state.currentVodShow.title}”. Continui cu Ep. ${nextEp.number}?`,
            () => playCartoonixEpisode(state.currentVodShow, nextEp, 0, true),
            () => { dom.video.pause(); }
          );
        } else {
          playCartoonixEpisode(state.currentVodShow, nextEp, 0, true);
        }
      }
    }
  });
}

// Channel Hopping
function playNextChannel() {
  if (state.filteredChannels.length === 0) return;
  const currentIdx = state.filteredChannels.indexOf(state.currentChannel);
  const nextIdx = (currentIdx + 1) >= state.filteredChannels.length ? 0 : currentIdx + 1;
  playChannel(state.filteredChannels[nextIdx]);
  focusCard(nextIdx);
}

function playPreviousChannel() {
  if (state.filteredChannels.length === 0) return;
  const currentIdx = state.filteredChannels.indexOf(state.currentChannel);
  const prevIdx = (currentIdx - 1) < 0 ? state.filteredChannels.length - 1 : currentIdx - 1;
  playChannel(state.filteredChannels[prevIdx]);
  focusCard(prevIdx);
}

function focusCard(index) {
  state.focusedIndex = index;
  const cards = dom.channelsContainer.querySelectorAll('.channel-card');
  cards.forEach(c => c.classList.remove('focused'));
  if (cards[index]) {
    cards[index].classList.add('focused');
    cards[index].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

// Settings Modal & Persistence
function setupSettings() {
  dom.btnSettings.addEventListener('click', () => {
    dom.proxyModeSelect.value = state.proxyMode;
    dom.customProxyInput.value = state.customProxyUrl;
    dom.customProxyGroup.classList.toggle('hidden', state.proxyMode !== 'custom');
    updateParentalSettingsUi();
    dom.settingsModal.classList.remove('hidden');
  });

  const btnToggleAdult = document.getElementById('btn-toggle-adult-lock');
  const verifyBox = document.getElementById('parental-pin-verify-box');
  const inpVerify = document.getElementById('inp-parental-verify-pin');
  const btnConfirmVerify = document.getElementById('btn-confirm-parental-pin');
  const btnShowChangePin = document.getElementById('btn-show-change-pin');
  const changeBox = document.getElementById('parental-pin-change-box');
  const inpOldPin = document.getElementById('inp-parental-old-pin');
  const inpNewPin = document.getElementById('inp-parental-new-pin');
  const btnSaveNewPin = document.getElementById('btn-save-new-pin');

  if (btnToggleAdult) {
    btnToggleAdult.onclick = () => {
      const p = getParentalPrefs();
      if (p.adult_unlocked) {
        localStorage.setItem('flolite_adult_unlocked', '0');
        updateParentalSettingsUi();
        pushParentalPrefsToCloud();
        renderCategories();
        filterAndRenderChannels();
        moviesState.catalog = null;
        if (state.currentMode === 'movies') renderMoviesShowcase();
      } else if (verifyBox) {
        verifyBox.classList.toggle('hidden');
        if (inpVerify) { inpVerify.value = ''; inpVerify.focus(); }
      }
    };
  }
  if (btnConfirmVerify && inpVerify) {
    btnConfirmVerify.onclick = () => {
      const p = getParentalPrefs();
      if (inpVerify.value.trim() === p.parental_pin) {
        localStorage.setItem('flolite_adult_unlocked', '1');
        verifyBox?.classList.add('hidden');
        updateParentalSettingsUi();
        pushParentalPrefsToCloud();
        moviesState.catalog = null;
        if (state.currentMode === 'movies') renderMoviesShowcase();
      } else {
        alert('❌ PIN incorect!');
      }
    };
  }
  if (btnShowChangePin && changeBox) {
    btnShowChangePin.onclick = () => {
      changeBox.classList.toggle('hidden');
      if (inpOldPin) inpOldPin.focus();
    };
  }
  if (btnSaveNewPin && inpOldPin && inpNewPin) {
    btnSaveNewPin.onclick = () => {
      const p = getParentalPrefs();
      if (inpOldPin.value.trim() !== p.parental_pin) {
        alert('❌ PIN-ul vechi este incorect!');
        return;
      }
      const nextPin = inpNewPin.value.trim();
      if (!/^\d{4}$/.test(nextPin)) {
        alert('❌ PIN-ul nou trebuie să conțină exact 4 cifre!');
        return;
      }
      localStorage.setItem('flolite_parental_pin', nextPin);
      changeBox?.classList.add('hidden');
      inpOldPin.value = '';
      inpNewPin.value = '';
      updateParentalSettingsUi();
      pushParentalPrefsToCloud();
      alert('✅ Noul PIN Parental a fost salvat și sincronizat în cloud pe cont!');
    };
  }

  dom.btnCloseSettings.addEventListener('click', () => dom.settingsModal.classList.add('hidden'));

  dom.proxyModeSelect.addEventListener('change', (e) => {
    dom.customProxyGroup.classList.toggle('hidden', e.target.value !== 'custom');
  });

  dom.btnSaveSettings.addEventListener('click', () => {
    state.proxyMode = dom.proxyModeSelect.value;
    state.customProxyUrl = dom.customProxyInput.value.trim();

    localStorage.setItem('flolite_proxy_mode', state.proxyMode);
    localStorage.setItem('flolite_custom_proxy', state.customProxyUrl);

    dom.settingsModal.classList.add('hidden');
    if (state.currentChannel) {
      playChannel(state.currentChannel);
    }
  });
}

// Keyboard & TV Remote Control Navigation
function setupKeyboardShortcuts() {
  window.addEventListener('keydown', (e) => {
    const activeEl = document.activeElement;
    // If typing in any input/textarea/select or contenteditable (including Trial/Account auth inputs), don't intercept shortcuts
    if (
      activeEl && (
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT' ||
        activeEl.isContentEditable
      )
    ) {
      if (e.key === 'Escape') {
        activeEl.blur();
      }
      return;
    }

    const licOverlay = document.getElementById('web-license-overlay');
    if (licOverlay && !licOverlay.classList.contains('hidden')) {
      return;
    }

    if (e.key === 'Escape') {
      if (dom.epgModal && !dom.epgModal.classList.contains('hidden')) {
        closeEpgGuide();
        return;
      }
      if (dom.aboutModal && !dom.aboutModal.classList.contains('hidden')) {
        dom.aboutModal.classList.add('hidden');
        return;
      }
      if (dom.settingsModal && !dom.settingsModal.classList.contains('hidden')) {
        dom.settingsModal.classList.add('hidden');
        return;
      }
      if (dom.vodModal && !dom.vodModal.classList.contains('hidden')) {
        dom.vodModal.classList.add('hidden');
        return;
      }
    }

    // Direct channel digits (0-9)
    if (e.key >= '0' && e.key <= '9') {
      state.numBuffer += e.key;
      clearTimeout(state.numBufferTimeout);
      dom.pillChannel.textContent = `Salt la canalul #${state.numBuffer}...`;
      state.numBufferTimeout = setTimeout(() => {
        const num = parseInt(state.numBuffer, 10);
        state.numBuffer = '';
        if (num > 0 && num <= state.filteredChannels.length) {
          playChannel(state.filteredChannels[num - 1]);
          focusCard(num - 1);
        }
      }, 1200);
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (state.focusedIndex + 1 < state.filteredChannels.length) {
          focusCard(state.focusedIndex + 1);
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (state.focusedIndex - 1 >= 0) {
          focusCard(state.focusedIndex - 1);
        }
        break;
      case 'Enter':
        e.preventDefault();
        if (state.filteredChannels[state.focusedIndex]) {
          playChannel(state.filteredChannels[state.focusedIndex]);
        }
        break;
      case 'PageDown':
      case 'ChannelDown':
        e.preventDefault();
        playNextChannel();
        break;
      case 'PageUp':
      case 'ChannelUp':
        e.preventDefault();
        playPreviousChannel();
        break;
      case ' ':
        e.preventDefault();
        dom.btnPlayPause.click();
        break;
      case 'f':
      case 'F':
        dom.btnFullscreen.click();
        break;
      case 'g':
      case 'G':
        e.preventDefault();
        if (dom.epgModal && !dom.epgModal.classList.contains('hidden')) {
          closeEpgGuide();
        } else {
          openEpgGuide(state.currentChannel);
        }
        break;
      case 'm':
      case 'M':
        dom.btnMute.click();
        break;
      case 'i':
      case 'I':
        if (state.currentChannel) showOsd(state.currentChannel);
        break;
      case 'a':
      case 'A':
        cycleAspectRatio();
        break;
      case 's':
      case 'S':
        toggleStatsHUD();
        break;
      case '/':
        e.preventDefault();
        dom.searchInput.focus();
        break;
    }
  });
}

// Screen Wake Lock API (prevents display sleep during video playback)
let wakeLockSentinel = null;

async function requestScreenWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    }
  } catch (err) {
    console.log('Screen Wake Lock error or denied:', err);
  }
}

function releaseScreenWakeLock() {
  if (wakeLockSentinel !== null) {
    wakeLockSentinel.release().catch(() => {});
    wakeLockSentinel = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.currentChannel && !state.currentChannel.is_radio && !dom.video.paused) {
    requestScreenWakeLock();
  }
});

// MediaSession API (Lockscreen, Bluetooth & Android Auto integration)
function updateMediaSession(channel) {
  if ('mediaSession' in navigator && channel) {
    try {
      const logoUrl = channel.logo ? (window.location.origin + '/' + channel.logo) : (window.location.origin + '/logos/acasa4k.png');
      navigator.mediaSession.metadata = new MediaMetadata({
        title: channel.name,
        artist: channel.is_radio ? 'Radio Live • FloLite 4.5' : 'TV Live • FloLite 4.5',
        album: channel.group || 'FloLite Universal',
        artwork: [
          { src: logoUrl, sizes: '128x128', type: 'image/png' },
          { src: logoUrl, sizes: '512x512', type: 'image/png' }
        ]
      });

      navigator.mediaSession.setActionHandler('play', () => {
        dom.video.play().catch(() => {});
        dom.btnPlayPause.textContent = '⏸';
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        dom.video.pause();
        dom.btnPlayPause.textContent = '▶';
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => playPreviousChannel());
      navigator.mediaSession.setActionHandler('nexttrack', () => playNextChannel());
    } catch (e) {
      console.warn('MediaSession error:', e);
    }
  }
}

// About Modal & Live Diagnostics
function setupAboutModal() {
  if (dom.btnAbout && dom.aboutModal) {
    dom.btnAbout.addEventListener('click', () => {
      const diagChannels = document.getElementById('diag-channels-count');
      if (diagChannels) diagChannels.textContent = `${state.channels.length} posturi TV & Radio`;

      const diagHls = document.getElementById('diag-hls-mode');
      if (diagHls) {
        const hasMpegTs = typeof window.mpegts !== 'undefined' && mpegts.getFeatureList().mseLivePlayback;
        const hasHls = window.Hls && Hls.isSupported();
        diagHls.textContent = hasHls && hasMpegTs
          ? 'HLS.js + mpegts.js Hybrid (Hardware Accelerated)'
          : (hasHls ? 'HLS.js Hardware Accelerated' : 'Native Browser HLS');
      }

      const diagWake = document.getElementById('diag-wakelock');
      if (diagWake) diagWake.textContent = 'wakeLock' in navigator ? (wakeLockSentinel ? 'Activ (Ecran blocat aprins)' : 'Suportat (Standby)') : 'Nesuportat pe acest browser';

      const diagMedia = document.getElementById('diag-mediasession');
      if (diagMedia) diagMedia.textContent = 'mediaSession' in navigator ? 'Activ (Integrare mașină & lockscreen)' : 'Nesuportat';

      const diagProxy = document.getElementById('diag-proxy-status');
      if (diagProxy) {
        diagProxy.textContent = state.proxyMode === 'auto' ? 'Automat (Cloudflare Functions / Native)' : `Mod ${state.proxyMode.toUpperCase()}`;
      }

      dom.aboutModal.classList.remove('hidden');
    });

    if (dom.btnCloseAbout) {
      dom.btnCloseAbout.addEventListener('click', () => dom.aboutModal.classList.add('hidden'));
    }
    if (dom.btnAboutClose) {
      dom.btnAboutClose.addEventListener('click', () => dom.aboutModal.classList.add('hidden'));
    }

    dom.aboutModal.addEventListener('click', (e) => {
      if (e.target === dom.aboutModal) dom.aboutModal.classList.add('hidden');
    });
  }
}

// Encode URI Path for Cartoonix streaming assets
function encodeUriPath(path) {
  if (!path) return '';
  return path.split('/').map(part => encodeURIComponent(part)).join('/');
}

// VOD Library: Cartoonix, Cinepub & Cinemaraton Play
async function ensureVodCatalogLoaded() {
  if (state.vodLoaded) return;
  try {
    const [res, cmRes] = await Promise.all([
      currentBootSessionToken
        ? fetch(`/api/vod/catalog?st=${encodeURIComponent(currentBootSessionToken)}`).catch(() => null)
        : Promise.resolve(null),
      fetch('/cinemaraton_catalog.json').catch(() => null),
    ]);
    if (res && res.ok) {
      const vodData = await res.json();
      state.cartoonixCatalog = Array.isArray(vodData.cartoonix) ? vodData.cartoonix : [];
      const cineObj = vodData.cinepub || {};
      state.cinepubCatalog = Array.isArray(cineObj.movies) ? cineObj.movies : (Array.isArray(cineObj) ? cineObj : []);
    }
    if (cmRes && cmRes.ok) {
      const cmData = await cmRes.json();
      state.cinemaratonCatalog = Array.isArray(cmData.movies) ? cmData.movies : [];
      state.cinemaratonCategories = Array.isArray(cmData.categories) ? cmData.categories : ['Toate Filmele'];
    }
    if (state.cartoonixCatalog.length || state.cinepubCatalog.length || state.cinemaratonCatalog.length) {
      state.vodLoaded = true;
    }
  } catch (e) {
    console.error('Error loading VOD catalogs:', e);
  }
}

async function loadAndRenderVod() {
  if (!state.vodLoaded) {
    dom.spinner.classList.remove('hidden');
    await ensureVodCatalogLoaded();
    dom.spinner.classList.add('hidden');
  }

  renderVodUI();
}

function renderVodUI() {
  if (dom.tabVodCartoonix) dom.tabVodCartoonix.classList.toggle('active', state.activeVodPlatform === 'cartoonix');
  if (dom.tabVodCinepub) dom.tabVodCinepub.classList.toggle('active', state.activeVodPlatform === 'cinepub');
  if (dom.tabVodCinemaraton) dom.tabVodCinemaraton.classList.toggle('active', state.activeVodPlatform === 'cinemaraton');

  renderVodContinueWatching();
  buildVodCategories();
  renderVodGrid();
}

function renderVodContinueWatching() {
  const sec = document.getElementById('vod-continue-section');
  const listEl = document.getElementById('vod-continue-list');
  if (!sec || !listEl) return;
  const items = getVodProgressList();
  if (!items.length) {
    sec.classList.add('hidden');
    return;
  }
  sec.classList.remove('hidden');
  listEl.innerHTML = '';
  items.slice(0, 12).forEach((it) => {
    const pct = it.durationMs > 0 ? Math.min(100, Math.round((it.positionMs * 100) / it.durationMs)) : 15;
    const min = Math.floor((it.positionMs || 0) / 60000);
    const secRem = Math.floor(((it.positionMs || 0) % 60000) / 1000);
    const card = document.createElement('div');
    card.className = 'vod-continue-card';
    card.innerHTML = `
      <div style="font-size:11px;color:#00e5ff;font-weight:700;">${it.catalog || 'VOD'}${it.episodeNumber ? ` • Part/Ep. ${it.episodeNumber}` : ''}</div>
      <div style="font-size:13px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${it.title}</div>
      <div style="font-size:11px;color:#94a3b8;margin-top:2px;">${it.subtitle || ''}${min || secRem ? ` • ${String(min).padStart(2, '0')}:${String(secRem).padStart(2, '0')}` : ''}</div>
      <div class="vod-continue-bar"><div style="width:${pct}%"></div></div>
    `;
    card.onclick = () => {
      const catUpper = (it.catalog || '').toUpperCase();
      if (catUpper === 'CINEPUB') {
        const mv = (state.cinepubCatalog || []).find((m) => m.title === it.title || m.yt_id === it.id);
        if (mv) playCinepubMovie(mv);
      } else if (catUpper === 'CINEMARATON') {
        const cm = (state.cinemaratonCatalog || []).find((m) => m.title === it.title || m.id === it.id);
        if (cm) {
          const vids = cm.videos || [];
          const vid = vids[Math.max(0, (it.episodeNumber || 1) - 1)] || vids[0];
          if (vid) playCinemaratonMovie(cm, vid, Math.max(1, Number(it.episodeNumber || 1)), it.positionMs || 0, false);
        }
      } else {
        const sh = (state.cartoonixCatalog || []).find((s) => s.title === it.title || String(s.id) === String(it.id));
        if (sh && sh.episodes && sh.episodes.length) {
          const ep = sh.episodes[Math.max(0, (it.episodeNumber || 1) - 1)] || sh.episodes[0];
          playCartoonixEpisode(sh, ep, it.positionMs || 0);
        }
      }
    };
    listEl.appendChild(card);
  });
}

function buildVodCategories() {
  let categories = ['Toate'];
  if (state.activeVodPlatform === 'cartoonix') {
    categories = ['Toate', 'Cartoon Network', 'Jetix', 'Minimax', 'Boomerang'];
  } else if (state.activeVodPlatform === 'cinemaraton') {
    categories = (state.cinemaratonCategories && state.cinemaratonCategories.length)
      ? state.cinemaratonCategories
      : ['Toate Filmele', 'Filme Iubite', 'Comedie', 'Dramă', 'Acțiune', 'Aventură', 'Romantic'];
    if (!categories.some(c => c.toLowerCase() === (state.currentVodCategory || '').toLowerCase())) {
      state.currentVodCategory = categories[0];
    }
  } else {
    categories = ['Toate', 'Lungmetraje', 'Scurtmetraje', 'Documentare', 'Animație', 'UNATC', 'UBB', 'Experimentale'];
  }

  dom.vodCategoriesBar.innerHTML = '';
  categories.forEach(cat => {
    const chip = document.createElement('button');
    const isActive = cat.toLowerCase() === state.currentVodCategory.toLowerCase();
    chip.className = `vod-chip ${isActive ? 'active' : ''}`;
    chip.textContent = cat;
    chip.addEventListener('click', () => {
      state.currentVodCategory = cat;
      document.querySelectorAll('.vod-chip').forEach(el => el.classList.remove('active'));
      chip.classList.add('active');
      renderVodGrid();
    });
    dom.vodCategoriesBar.appendChild(chip);
  });
}

function renderVodGrid() {
  dom.vodGridContainer.innerHTML = '';
  const query = (state.vodSearchQuery || '').toLowerCase().trim();
  const cat = (state.currentVodCategory || 'Toate').toLowerCase();

  if (state.activeVodPlatform === 'cartoonix') {
    let list = state.cartoonixCatalog;
    if (cat !== 'toate') {
      list = list.filter(s => (s.channel && s.channel.toLowerCase() === cat) || (s.category && s.category.toLowerCase().includes(cat)));
    }
    if (query) {
      list = list.filter(s => (s.title && s.title.toLowerCase().includes(query)) || (s.description && s.description.toLowerCase().includes(query)));
    }

    if (list.length === 0) {
      dom.vodGridContainer.innerHTML = `<div class="vod-empty" style="padding: 40px; text-align: center; color: #94a3b8; font-size: 15px;">🔍 Niciun desen animat găsit</div>`;
      return;
    }

    list.forEach(show => {
      const card = document.createElement('div');
      card.className = 'vod-card';
      const thumb = show.thumbnail || show.banner || 'logos/cartoonix.png';
      const epCount = show.episodes ? show.episodes.length : 0;
      card.innerHTML = `
        <div class="vod-card-thumb-wrap">
          <img class="vod-card-thumb" src="${thumb}" alt="${show.title}" loading="lazy">
          <span class="vod-card-badge">${show.channel || 'Cartoonix'}</span>
        </div>
        <div class="vod-card-info">
          <div class="vod-card-title">${show.title}</div>
          <div class="vod-card-sub">${epCount} Episoade • ${show.year || 'Dublat'}</div>
        </div>
      `;
      card.addEventListener('click', () => openCartoonixDetails(show));
      dom.vodGridContainer.appendChild(card);
    });
  } else if (state.activeVodPlatform === 'cinemaraton') {
    let list = state.cinemaratonCatalog || [];
    if (cat !== 'toate filmele' && cat !== 'toate') {
      list = list.filter(m => m.categories && m.categories.some(c => c.toLowerCase() === cat));
    }
    if (query) {
      list = list.filter(m =>
        (m.title && m.title.toLowerCase().includes(query)) ||
        (m.synopsis && m.synopsis.toLowerCase().includes(query)) ||
        (m.director && m.director.toLowerCase().includes(query)) ||
        (m.actors && m.actors.toLowerCase().includes(query)) ||
        (m.year && m.year.includes(query))
      );
    }

    if (list.length === 0) {
      dom.vodGridContainer.innerHTML = `<div class="vod-empty" style="padding: 40px; text-align: center; color: #94a3b8; font-size: 15px;">🔍 Niciun film Cinemaraton Play găsit</div>`;
      return;
    }

    list.forEach(movie => {
      const card = document.createElement('div');
      card.className = 'vod-card';
      const poster = movie.poster || 'logos/cinemaratonplay.png';
      card.innerHTML = `
        <div class="vod-card-thumb-wrap">
          <img class="vod-card-thumb" data-vod-type="cinemaraton" src="${poster}" alt="${movie.title}" loading="lazy">
          <span class="vod-card-badge" style="color: #C4B5FD;">${movie.genre || 'Cinemaraton'}</span>
        </div>
        <div class="vod-card-info">
          <div class="vod-card-title">${movie.title}</div>
          <div class="vod-card-sub">${movie.year || ''} • ${movie.duration || 'Online'}</div>
        </div>
      `;
      card.addEventListener('click', () => openCinemaratonDetails(movie));
      dom.vodGridContainer.appendChild(card);
    });
  } else {
    // Cinepub
    let list = state.cinepubCatalog;
    if (cat !== 'toate') {
      list = list.filter(m => m.categories && m.categories.some(c => c.toLowerCase().includes(cat)));
    }
    if (query) {
      list = list.filter(m => (m.title && m.title.toLowerCase().includes(query)) || (m.synopsis && m.synopsis.toLowerCase().includes(query)) || (m.year && m.year.includes(query)));
    }

    if (list.length === 0) {
      dom.vodGridContainer.innerHTML = `<div class="vod-empty" style="padding: 40px; text-align: center; color: #94a3b8; font-size: 15px;">🔍 Niciun film Cinepub găsit</div>`;
      return;
    }

    list.forEach(movie => {
      const card = document.createElement('div');
      card.className = 'vod-card';
      const poster = movie.poster || 'logos/cinepub.png';
      card.innerHTML = `
        <div class="vod-card-thumb-wrap">
          <img class="vod-card-thumb" data-vod-type="cinepub" src="${poster}" alt="${movie.title}" loading="lazy">
          <span class="vod-card-badge" style="color: #F59E0B;">Cinepub</span>
        </div>
        <div class="vod-card-info">
          <div class="vod-card-title">${movie.title}</div>
          <div class="vod-card-sub">${movie.year || ''} • ${movie.duration || 'Online'}</div>
        </div>
      `;
      card.addEventListener('click', () => openCinepubDetails(movie));
      dom.vodGridContainer.appendChild(card);
    });
  }
}

function openCartoonixDetails(show) {
  dom.vodModalTitle.textContent = show.title;
  const thumb = show.thumbnail || show.banner || 'logos/cartoonix.png';
  const episodes = show.episodes || [];

  let epsHtml = '';
  episodes.forEach((ep, idx) => {
    epsHtml += `
      <button class="vod-ep-btn" data-idx="${idx}">
        <span class="vod-ep-num">#${idx + 1}</span>
        <span class="vod-ep-title">${ep.title}</span>
      </button>
    `;
  });

  dom.vodModalBody.innerHTML = `
    <div class="vod-detail-hero">
      <img src="${thumb}" class="vod-detail-poster" alt="${show.title}">
      <div class="vod-detail-meta">
        <h4 class="vod-detail-title">${show.title}</h4>
        <div class="vod-detail-badges">
          <span class="vod-meta-badge">${show.channel || 'Desene'}</span>
          <span class="vod-meta-badge">${episodes.length} Episoade</span>
          ${show.year ? `<span class="vod-meta-badge">${show.year}</span>` : ''}
        </div>
        <p class="vod-detail-synopsis">${show.description || 'Desene animate clasice dublate în limba română din colecția Cartoonix.'}</p>
      </div>
    </div>
    <div class="vod-episodes-heading">Episoade Disponibile (${episodes.length}):</div>
    <div class="vod-episodes-grid">
      ${epsHtml}
    </div>
  `;

  dom.vodModalBody.querySelectorAll('.vod-ep-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.idx, 10);
      const ep = episodes[idx];
      if (ep) {
        playCartoonixEpisode(show, ep);
      }
    });
  });

  dom.vodModal.classList.remove('hidden');
}

function openCinepubDetails(movie) {
  dom.vodModalTitle.textContent = movie.title;
  const poster = movie.poster || 'logos/cinepub.png';

  dom.vodModalBody.innerHTML = `
    <div class="vod-detail-hero">
      <img src="${poster}" data-vod-type="cinepub" class="vod-detail-poster" alt="${movie.title}">
      <div class="vod-detail-meta">
        <h4 class="vod-detail-title">${movie.title}</h4>
        <div class="vod-detail-badges">
          <span class="vod-meta-badge" style="color: #F59E0B;">Cinepub Oficial</span>
          ${movie.year ? `<span class="vod-meta-badge">${movie.year}</span>` : ''}
          ${movie.duration ? `<span class="vod-meta-badge">${movie.duration}</span>` : ''}
        </div>
        <p class="vod-detail-synopsis">${movie.synopsis || 'Film din arhiva de patrimoniu a cinematografiei românești oferit prin Cinepub.'}</p>
        ${movie.director ? `<p class="vod-detail-synopsis" style="margin-top: 4px;"><strong>Regie:</strong> ${movie.director}</p>` : ''}
        <button id="btn-watch-cinepub-now" class="vod-btn-play-movie">▶ Vizionează Filmul Acum</button>
      </div>
    </div>
  `;

  const watchBtn = dom.vodModalBody.querySelector('#btn-watch-cinepub-now');
  if (watchBtn) {
    watchBtn.addEventListener('click', () => {
      playCinepubMovie(movie);
    });
  }

  dom.vodModal.classList.remove('hidden');
}

function openCinemaratonDetails(movie) {
  dom.vodModalTitle.textContent = movie.title;
  const poster = movie.poster || 'logos/cinemaratonplay.png';
  const vids = movie.videos || [];
  const hasParts = vids.length > 1;

  let partsHtml = '';
  if (hasParts) {
    vids.forEach((v, idx) => {
      partsHtml += `
        <button class="vod-ep-btn" data-part-idx="${idx}">
          <span class="vod-ep-num">P${idx + 1}</span>
          <span class="vod-ep-title">${v.title || ('Partea ' + (idx + 1))}</span>
        </button>
      `;
    });
  }

  dom.vodModalBody.innerHTML = `
    <div class="vod-detail-hero">
      <img src="${poster}" data-vod-type="cinemaraton" class="vod-detail-poster" alt="${movie.title}">
      <div class="vod-detail-meta">
        <h4 class="vod-detail-title">${movie.title}</h4>
        <div class="vod-detail-badges">
          <span class="vod-meta-badge" style="color: #C4B5FD;">Cinemaraton Play</span>
          ${movie.genre ? `<span class="vod-meta-badge">${movie.genre}</span>` : ''}
          ${movie.year ? `<span class="vod-meta-badge">${movie.year}</span>` : ''}
          ${movie.duration ? `<span class="vod-meta-badge">${movie.duration}</span>` : ''}
          ${movie.rating ? `<span class="vod-meta-badge">${movie.rating}</span>` : ''}
        </div>
        <p class="vod-detail-synopsis">${movie.synopsis || 'Film clasic românesc din colecția Cinemaraton Play.'}</p>
        ${movie.director ? `<p class="vod-detail-synopsis" style="margin-top: 4px;"><strong>Regie:</strong> ${movie.director}</p>` : ''}
        ${movie.actors ? `<p class="vod-detail-synopsis" style="margin-top: 2px;"><strong>Cu:</strong> ${movie.actors}</p>` : ''}
        <div>
          <button id="btn-watch-cm-now" class="vod-btn-play-movie">${hasParts ? '▶ Redă Partea 1' : '▶ Vizionează Filmul Acum'}</button>
          ${(movie.trailer_url || movie.trailer_uuid) ? `<button id="btn-watch-cm-trailer" class="vod-btn-trailer-movie">🎬 Vezi Trailer</button>` : ''}
        </div>
      </div>
    </div>
    ${hasParts ? `<div class="vod-episodes-heading">Părți Disponibile (${vids.length}):</div><div class="vod-episodes-grid">${partsHtml}</div>` : ''}
  `;

  const watchBtn = dom.vodModalBody.querySelector('#btn-watch-cm-now');
  if (watchBtn && vids.length) {
    watchBtn.addEventListener('click', () => {
      playCinemaratonMovie(movie, vids[0], 1, 0, false);
    });
  }
  const trailerBtn = dom.vodModalBody.querySelector('#btn-watch-cm-trailer');
  if (trailerBtn) {
    trailerBtn.addEventListener('click', () => {
      playCinemaratonMovie(movie, null, 1, 0, true);
    });
  }
  dom.vodModalBody.querySelectorAll('.vod-ep-btn[data-part-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.partIdx, 10);
      if (vids[idx]) playCinemaratonMovie(movie, vids[idx], idx + 1, 0, false);
    });
  });

  dom.vodModal.classList.remove('hidden');
}

async function playCinemaratonMovie(movie, videoObj, partNumber = 1, resumeMs = 0, isTrailer = false) {
  const canPlay = await notifyPlaybackStarted();
  if (!canPlay) return;

  dom.spinner.classList.remove('hidden');
  let streamUrl = '';
  try {
    if (isTrailer && movie.trailer_url) {
      streamUrl = movie.trailer_url;
    } else {
      const targetUuid = isTrailer ? movie.trailer_uuid : (videoObj && videoObj.uuid);
      if (!targetUuid) throw new Error('Video indisponibil');
      const res = await fetch(`/api/vod/cinemaraton-playback?uuid=${encodeURIComponent(targetUuid)}&st=${encodeURIComponent(currentBootSessionToken)}`);
      const data = await res.json();
      if (!res.ok || !data.stream_url) {
        throw new Error(data.error || 'Flux indisponibil');
      }
      streamUrl = data.stream_url;
    }
  } catch (err) {
    dom.spinner.classList.add('hidden');
    alert(err.message || 'Eroare la pornirea filmului Cinemaraton Play');
    return;
  }

  state.currentVodShow = null;
  state.currentVodEpisode = null;
  state.currentVodMovie = movie;
  state.isVodPlaying = true;

  if (dom.youtubePlayer) {
    dom.youtubePlayer.src = '';
    dom.youtubePlayer.classList.add('hidden');
  }
  dom.video.classList.remove('hidden');

  await destroyActivePlayers();
  clearInterval(vodProgressTimer);

  if (!isTrailer && !resumeMs) {
    const saved = getVodProgressList().find(
      (x) => x.catalog === 'CINEMARATON' && x.title === movie.title && Number(x.episodeNumber || 1) === partNumber
    );
    if (saved && saved.positionMs > 5000) resumeMs = saved.positionMs;
  }

  if (streamUrl.includes('.m3u8') && typeof Hls !== 'undefined' && Hls.isSupported()) {
    const hls = new Hls({ enableWorker: true, autoStartLoad: true, maxBufferLength: 30 });
    state.hls = hls;
    hls.loadSource(streamUrl);
    hls.attachMedia(dom.video);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      if (resumeMs > 5000 && dom.video.duration && resumeMs / 1000 < dom.video.duration - 10) {
        dom.video.currentTime = resumeMs / 1000;
      }
      dom.spinner.classList.add('hidden');
      dom.video.play().catch(() => {});
    });
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (data && data.fatal) {
        dom.spinner.classList.add('hidden');
      }
    });
  } else {
    dom.video.src = streamUrl;
    dom.video.onloadedmetadata = () => {
      if (resumeMs > 5000 && dom.video.duration && resumeMs / 1000 < dom.video.duration - 10) {
        dom.video.currentTime = resumeMs / 1000;
      }
      dom.spinner.classList.add('hidden');
    };
    dom.video.play().catch(() => {});
  }

  if (!isTrailer) {
    const persistCm = () => {
      if (!state.isVodPlaying || !state.currentVodMovie) return;
      saveVodProgressLocalAndCloud({
        id: String(movie.id || movie.title),
        title: movie.title,
        subtitle: (videoObj && videoObj.title) || `${movie.duration || ''} • ${movie.year || ''}`,
        videoUrl: streamUrl,
        posterUrl: movie.poster || '',
        catalog: 'CINEMARATON',
        channel: 'Cinemaraton Play',
        episodeNumber: partNumber,
        positionMs: Math.round((dom.video.currentTime || 0) * 1000),
        durationMs: Math.round((dom.video.duration || 0) * 1000),
        timestamp: Date.now(),
      });
    };
    persistCm();
    vodProgressTimer = setInterval(persistCm, 10000);
  }

  const labelTitle = isTrailer ? `${movie.title} (Trailer)` : ((movie.videos && movie.videos.length > 1 && videoObj) ? `${movie.title} • ${videoObj.title}` : movie.title);
  if (dom.mainContent) dom.mainContent.classList.add('vod-playing');
  if (dom.playerSection) dom.playerSection.classList.remove('hidden');
  if (dom.vodTheatreBar) {
    dom.vodTheatreBar.classList.remove('hidden');
    dom.vodTheatreBadge.textContent = 'CINEMARATON';
    dom.vodTheatreBadge.className = 'vod-theatre-badge badge-cinemaraton';
    dom.vodTheatreTitle.textContent = labelTitle;
    dom.btnVodPrevEp.classList.add('hidden');
    dom.btnVodNextEp.classList.add('hidden');
  }

  if (dom.vodNowWatchingBar) {
    dom.vodNowWatchingBar.classList.remove('hidden');
    dom.nowWatchingTitle.textContent = labelTitle;
  }

  dom.osdName.textContent = movie.title;
  dom.osdGroup.textContent = `Cinemaraton Play • ${movie.year || ''}`;
  showOsd({
    name: movie.title,
    group: `Cinemaraton Play • ${movie.year || ''}`,
    resolution: 'FHD',
    logo: 'logos/cinemaratonplay.png'
  });

  closeVodModal();
  if (dom.playerSection) {
    dom.playerSection.scrollIntoView({ behavior: 'smooth' });
  }
}

function closeVodModal() {
  if (dom.vodModal) {
    dom.vodModal.classList.add('hidden');
  }
}

async function playCartoonixEpisode(show, episode, resumeMs = 0, isAutoNext = false) {
  if (!isAutoNext) vodConsecutiveAutoEps = 0;
  const canPlay = await notifyPlaybackStarted();
  if (!canPlay) return;

  state.currentVodShow = show;
  state.currentVodEpisode = episode;
  state.currentVodMovie = null;
  state.isVodPlaying = true;

  if (dom.youtubePlayer) {
    dom.youtubePlayer.src = '';
    dom.youtubePlayer.classList.add('hidden');
  }
  dom.video.classList.remove('hidden');

  await destroyActivePlayers();
  clearInterval(vodProgressTimer);

  const fullUrl = 'https://cartoonix.ro/api' + encodeUriPath(episode.video_url);
  const eps = show.episodes || [];
  const epIdx = Math.max(0, eps.indexOf(episode));
  if (!resumeMs) {
    const saved = getVodProgressList().find(
      (x) => x.catalog === 'CARTOONIX' && x.title === show.title && Number(x.episodeNumber || 1) === epIdx + 1
    );
    if (saved && saved.positionMs > 5000) resumeMs = saved.positionMs;
  }

  dom.video.src = fullUrl;
  dom.video.onloadedmetadata = () => {
    if (resumeMs > 5000 && dom.video.duration && resumeMs / 1000 < dom.video.duration - 10) {
      dom.video.currentTime = resumeMs / 1000;
    }
  };
  dom.video.play().catch(e => console.warn('Episode play error:', e));

  const persistCur = () => {
    if (!state.isVodPlaying || !state.currentVodShow) return;
    saveVodProgressLocalAndCloud({
      id: String(show.id || show.title),
      title: show.title,
      subtitle: episode.title || `Episod ${epIdx + 1}`,
      videoUrl: fullUrl,
      posterUrl: show.thumbnail || show.banner || '',
      catalog: 'CARTOONIX',
      channel: show.channel || 'Cartoonix',
      episodeNumber: epIdx + 1,
      positionMs: Math.round((dom.video.currentTime || 0) * 1000),
      durationMs: Math.round((dom.video.duration || 0) * 1000),
      timestamp: Date.now(),
    });
  };
  persistCur();
  vodProgressTimer = setInterval(persistCur, 10000);

  // Enable Theatre Mode & show VOD Theatre Controls
  if (dom.mainContent) dom.mainContent.classList.add('vod-playing');
  if (dom.playerSection) dom.playerSection.classList.remove('hidden');
  if (dom.vodTheatreBar) {
    dom.vodTheatreBar.classList.remove('hidden');
    dom.vodTheatreBadge.textContent = 'CARTOONIX';
    dom.vodTheatreBadge.className = 'vod-theatre-badge badge-cartoonix';
    dom.vodTheatreTitle.textContent = `${show.title} • ${episode.title}`;

    const idx = eps.indexOf(episode);
    dom.btnVodPrevEp.classList.toggle('hidden', idx <= 0);
    dom.btnVodNextEp.classList.toggle('hidden', idx < 0 || idx >= eps.length - 1);
  }

  if (dom.vodNowWatchingBar) {
    dom.vodNowWatchingBar.classList.remove('hidden');
    dom.nowWatchingTitle.textContent = `${show.title} • ${episode.title}`;
  }

  dom.osdName.textContent = show.title;
  dom.osdGroup.textContent = show.channel || 'Cartoonix';
  dom.osdEpgTitle.textContent = episode.title;
  showOsd({
    name: show.title,
    group: show.channel || 'Cartoonix',
    resolution: 'FHD',
    logo: 'logos/cartoonix.png'
  });

  closeVodModal();
  if (dom.playerSection) {
    dom.playerSection.scrollIntoView({ behavior: 'smooth' });
  }
}

async function playCinepubMovie(movie) {
  const canPlay = await notifyPlaybackStarted();
  if (!canPlay) return;

  state.currentVodShow = null;
  state.currentVodEpisode = null;
  state.currentVodMovie = movie;
  state.isVodPlaying = true;
  clearInterval(vodProgressTimer);

  saveVodProgressLocalAndCloud({
    id: String(movie.yt_id || movie.title),
    title: movie.title,
    subtitle: `Film ${movie.year || 'Cinepub'}`,
    videoUrl: `yt:${movie.yt_id || ''}`,
    posterUrl: movie.poster || '',
    catalog: 'CINEPUB',
    channel: 'Cinepub',
    episodeNumber: 1,
    positionMs: 0,
    durationMs: 0,
    timestamp: Date.now(),
  });

  destroyActivePlayers();
  dom.video.pause();
  dom.video.removeAttribute('src');
  dom.video.classList.add('hidden');

  if (dom.youtubePlayer) {
    dom.youtubePlayer.classList.remove('hidden');
    // cc_load_policy=1&cc_lang_pref=ro&hl=ro for default Romanian subtitles
    dom.youtubePlayer.src = `https://www.youtube-nocookie.com/embed/${movie.yt_id}?autoplay=1&cc_load_policy=1&cc_lang_pref=ro&hl=ro&rel=0`;
  }

  // Enable Theatre Mode & show VOD Theatre Controls
  if (dom.mainContent) dom.mainContent.classList.add('vod-playing');
  if (dom.playerSection) dom.playerSection.classList.remove('hidden');
  if (dom.vodTheatreBar) {
    dom.vodTheatreBar.classList.remove('hidden');
    dom.vodTheatreBadge.textContent = 'CINEPUB';
    dom.vodTheatreBadge.className = 'vod-theatre-badge badge-cinepub';
    dom.vodTheatreTitle.textContent = `${movie.title} (${movie.year || 'Film Online'})`;
    dom.btnVodPrevEp.classList.add('hidden');
    dom.btnVodNextEp.classList.add('hidden');
  }

  if (dom.vodNowWatchingBar) {
    dom.vodNowWatchingBar.classList.remove('hidden');
    dom.nowWatchingTitle.textContent = `${movie.title} (${movie.year || 'Film Online'})`;
  }

  dom.osdName.textContent = movie.title;
  dom.osdGroup.textContent = `Cinepub • ${movie.year || ''}`;
  showOsd({
    name: movie.title,
    group: `Cinepub • ${movie.year || ''}`,
    resolution: 'HD',
    logo: 'logos/cinepub.png'
  });

  closeVodModal();
  if (dom.playerSection) {
    dom.playerSection.scrollIntoView({ behavior: 'smooth' });
  }
}

function closeVodPlayer() {
  clearInterval(vodProgressTimer);
  state.isVodPlaying = false;
  state.currentVodShow = null;
  state.currentVodEpisode = null;
  state.currentVodMovie = null;

  dom.video.pause();
  dom.video.removeAttribute('src');
  dom.video.load();

  if (dom.youtubePlayer) {
    dom.youtubePlayer.src = '';
    dom.youtubePlayer.classList.add('hidden');
  }

  if (dom.mainContent) dom.mainContent.classList.remove('vod-playing');
  if (dom.playerSection) dom.playerSection.classList.add('hidden');
  if (dom.vodTheatreBar) dom.vodTheatreBar.classList.add('hidden');
  if (dom.vodNowWatchingBar) dom.vodNowWatchingBar.classList.add('hidden');

  if (dom.mainContent) {
    dom.mainContent.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function playNextVodEpisode() {
  if (!state.currentVodShow || !state.currentVodEpisode) return;
  const eps = state.currentVodShow.episodes || [];
  const curIdx = eps.indexOf(state.currentVodEpisode);
  if (curIdx >= 0 && curIdx + 1 < eps.length) {
    playCartoonixEpisode(state.currentVodShow, eps[curIdx + 1]);
  }
}

function playPreviousVodEpisode() {
  if (!state.currentVodShow || !state.currentVodEpisode) return;
  const eps = state.currentVodShow.episodes || [];
  const curIdx = eps.indexOf(state.currentVodEpisode);
  if (curIdx > 0) {
    playCartoonixEpisode(state.currentVodShow, eps[curIdx - 1]);
  }
}

// ========================
// EPG PROGRAM GUIDE (DESKTOP + MOBILE)
// ========================
const epgGuideState = {
  selectedChannel: null,
  dayFilter: 'today',
  searchQuery: '',
  mobileShowSchedule: false
};

function updateEpgSyncBadge() {
  if (!dom.epgSyncStatus) return;
  const channelKeys = Object.keys(state.epg || {});
  const now = Date.now();
  let liveCount = 0;
  for (const key of channelKeys) {
    const list = state.epg[key];
    if (Array.isArray(list) && list.some(p => p.start <= now && p.stop > now)) {
      liveCount++;
    }
  }
  if (liveCount > 0) {
    dom.epgSyncStatus.textContent = `${liveCount} canale cu program LIVE`;
  } else if (channelKeys.length > 0) {
    dom.epgSyncStatus.textContent = `${channelKeys.length} ghiduri încărcate (Sync activ)`;
  } else {
    dom.epgSyncStatus.textContent = 'Se încarcă ghidul EPG...';
  }
}

function setEpgMobilePane(showSchedule) {
  epgGuideState.mobileShowSchedule = Boolean(showSchedule);
  if (dom.epgGuideBody) {
    dom.epgGuideBody.classList.toggle('mobile-show-schedule', epgGuideState.mobileShowSchedule);
  }
  if (dom.epgTabChannels) {
    dom.epgTabChannels.classList.toggle('active', !epgGuideState.mobileShowSchedule);
  }
  if (dom.epgTabSchedule) {
    dom.epgTabSchedule.classList.toggle('active', epgGuideState.mobileShowSchedule);
  }
}

function openEpgGuide(initialChannel = null) {
  if (!dom.epgModal) return;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }

  const hasEpgData = (c) => Boolean(c && !c.is_radio && c.epg_id && Array.isArray(state.epg[c.epg_id]) && state.epg[c.epg_id].length > 0);
  const firstEpgChannel =
    state.channels.find(c => hasEpgData(c) && getCurrentEpg(c.epg_id)) ||
    state.channels.find(c => hasEpgData(c));

  const targetChannel =
    (hasEpgData(initialChannel) ? initialChannel : null) ||
    (hasEpgData(state.currentChannel) ? state.currentChannel : null) ||
    firstEpgChannel ||
    initialChannel ||
    state.currentChannel ||
    state.channels.find(c => !c.is_radio) ||
    state.channels[0] ||
    null;

  epgGuideState.selectedChannel = targetChannel;
  epgGuideState.dayFilter = 'today';

  if (dom.epgDayFilters) {
    dom.epgDayFilters.querySelectorAll('.epg-day-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.day === 'today');
    });
  }

  // On narrow screens start on Schedule if we already have an active playing channel with EPG, otherwise Channels
  const isMobile = window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
  setEpgMobilePane(isMobile && hasEpgData(state.currentChannel));

  updateEpgSyncBadge();
  renderEpgChannels();
  renderEpgSchedule();

  dom.epgModal.classList.remove('hidden');

  // If EPG has too few current programs for today yet, kick off network sync in background
  if (typeof syncEpgFromNetwork === 'function') {
    const now = Date.now();
    let liveCount = 0;
    for (const list of Object.values(state.epg || {})) {
      if (Array.isArray(list) && list.some(p => p.start <= now && p.stop > now)) liveCount++;
    }
    if (liveCount < 10) {
      localStorage.removeItem('flolite_epg_timestamp');
      syncEpgFromNetwork();
    }
  }
}

function closeEpgGuide() {
  if (dom.epgModal) dom.epgModal.classList.add('hidden');
}

function renderEpgChannels() {
  if (!dom.epgChannelsPane) return;
  dom.epgChannelsPane.innerHTML = '';

  const q = epgGuideState.searchQuery.trim().toLowerCase();
  const tvChannels = (state.channels || []).filter(ch => !ch.is_radio);

  const filtered = tvChannels.filter(ch => {
    if (!q) return true;
    const nameMatch = (ch.name || '').toLowerCase().includes(q);
    const groupMatch = (ch.group || '').toLowerCase().includes(q);
    const cur = ch.epg_id ? getCurrentEpg(ch.epg_id) : null;
    const nxt = ch.epg_id ? getNextEpg(ch.epg_id) : null;
    const curMatch = cur && (cur.title || '').toLowerCase().includes(q);
    const nxtMatch = nxt && (nxt.title || '').toLowerCase().includes(q);
    return nameMatch || groupMatch || curMatch || nxtMatch;
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'epg-empty-state';
    empty.textContent = 'Niciun canal sau emisiune găsită pentru filtrul curent.';
    dom.epgChannelsPane.appendChild(empty);
    return;
  }

  const ordered = q
    ? filtered
    : filtered.slice().sort((a, b) => {
        const aHas = (a.epg_id && state.epg[a.epg_id] && state.epg[a.epg_id].length > 0) ? 1 : 0;
        const bHas = (b.epg_id && state.epg[b.epg_id] && state.epg[b.epg_id].length > 0) ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        return 0;
      });

  // Put channels with EPG first when not searching so guide feels rich immediately, while preserving active channel visibility
  const frag = document.createDocumentFragment();
  ordered.slice(0, 220).forEach(ch => {
    const row = document.createElement('button');
    row.type = 'button';
    const isSelected = epgGuideState.selectedChannel && epgGuideState.selectedChannel.id === ch.id;
    row.className = 'epg-channel-row' + (isSelected ? ' active' : '');

    const img = document.createElement('img');
    img.className = 'epg-row-logo';
    img.src = ch.logo || 'logos/acasa4k.png';
    img.alt = ch.name || '';
    img.loading = 'lazy';
    img.onerror = () => { img.src = 'logos/acasa4k.png'; };

    const info = document.createElement('div');
    info.className = 'epg-row-info';

    const title = document.createElement('span');
    title.className = 'epg-row-name';
    title.textContent = `${ch.number ? ch.number + '. ' : ''}${ch.name}`;

    const cur = ch.epg_id ? getCurrentEpg(ch.epg_id) : null;
    const nowLine = document.createElement('span');
    if (cur) {
      nowLine.className = 'epg-row-now';
      nowLine.textContent = `${formatTime(cur.start)} • ${cur.title}`;
    } else {
      const list = ch.epg_id && state.epg[ch.epg_id];
      nowLine.className = 'epg-row-now empty';
      nowLine.textContent = list && list.length > 0
        ? `${list.length} emisiuni în ghid`
        : `${ch.group || 'TV'} • Fără program EPG`;
    }

    info.appendChild(title);
    info.appendChild(nowLine);
    row.appendChild(img);
    row.appendChild(info);

    row.addEventListener('click', () => {
      epgGuideState.selectedChannel = ch;
      renderEpgChannels();
      renderEpgSchedule();
      setEpgMobilePane(true);
    });

    frag.appendChild(row);
  });

  dom.epgChannelsPane.appendChild(frag);
}

function renderEpgSchedule() {
  if (!dom.epgTimelineList) return;
  const ch = epgGuideState.selectedChannel;

  if (!ch) {
    dom.epgTimelineList.innerHTML = '';
    return;
  }

  if (dom.epgHeroLogo) {
    dom.epgHeroLogo.src = ch.logo || 'logos/acasa4k.png';
    dom.epgHeroLogo.onerror = () => { dom.epgHeroLogo.src = 'logos/acasa4k.png'; };
  }
  if (dom.epgHeroName) dom.epgHeroName.textContent = ch.name || 'Canal TV';
  if (dom.epgHeroGroup) dom.epgHeroGroup.textContent = `${ch.group || 'General'} • ${ch.resolution || 'HD'}`;

  dom.epgTimelineList.innerHTML = '';
  const rawList = (ch.epg_id && Array.isArray(state.epg[ch.epg_id])) ? state.epg[ch.epg_id] : [];

  if (rawList.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'epg-empty-state';
    empty.textContent = 'Momentan nu există program EPG disponibil pentru acest canal.';
    dom.epgTimelineList.appendChild(empty);
    return;
  }

  const now = Date.now();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayStartMs = startOfToday.getTime();
  const tomorrowStartMs = todayStartMs + 86400000;
  const dayAfterStartMs = tomorrowStartMs + 86400000;

  let items = rawList.slice().sort((a, b) => a.start - b.start);
  if (epgGuideState.dayFilter === 'today') {
    items = items.filter(p => p.stop > todayStartMs && p.start < tomorrowStartMs);
  } else if (epgGuideState.dayFilter === 'tomorrow') {
    items = items.filter(p => p.stop > tomorrowStartMs && p.start < dayAfterStartMs);
  }

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'epg-empty-state';
    empty.textContent = 'Nu sunt emisiuni pentru ziua selectată. Încearcă filtrul „Toate (48h)” sau așteaptă sincronizarea EPG.';
    dom.epgTimelineList.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  let liveCardEl = null;

  items.forEach(prog => {
    const isLive = prog.start <= now && prog.stop > now;
    const isPast = prog.stop <= now;

    const card = document.createElement('div');
    card.className = 'epg-prog-card' + (isLive ? ' is-live' : (isPast ? ' is-past' : ''));
    if (isLive) liveCardEl = card;

    const top = document.createElement('div');
    top.className = 'epg-prog-top';

    const timeEl = document.createElement('span');
    timeEl.className = 'epg-prog-time';
    const dayPrefix = epgGuideState.dayFilter === 'all'
      ? new Date(prog.start).toLocaleDateString('ro-RO', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ' • '
      : '';
    timeEl.textContent = `${dayPrefix}${formatTime(prog.start)} – ${formatTime(prog.stop)}`;
    top.appendChild(timeEl);

    if (isLive) {
      const livePill = document.createElement('span');
      livePill.className = 'epg-prog-live-pill';
      livePill.textContent = 'LIVE ACUM';
      top.appendChild(livePill);
    }

    const titleEl = document.createElement('div');
    titleEl.className = 'epg-prog-title';
    titleEl.textContent = prog.title || 'Emisiune TV';

    card.appendChild(top);
    card.appendChild(titleEl);

    if (prog.desc) {
      const descEl = document.createElement('div');
      descEl.className = 'epg-prog-desc';
      descEl.textContent = prog.desc;
      card.appendChild(descEl);
    }

    if (isLive) {
      const progBar = document.createElement('div');
      progBar.className = 'epg-prog-progress';
      const fill = document.createElement('div');
      fill.className = 'epg-prog-progress-fill';
      fill.style.width = `${Math.round(getProgressPercent(prog.start, prog.stop))}%`;
      progBar.appendChild(fill);
      card.appendChild(progBar);
    }

    frag.appendChild(card);
  });

  dom.epgTimelineList.appendChild(frag);
  if (liveCardEl) {
    requestAnimationFrame(() => {
      liveCardEl.scrollIntoView({ block: 'center', behavior: 'auto' });
    });
  }
}

function setupEpgGuide() {
  if (dom.btnEpgGuide) {
    dom.btnEpgGuide.addEventListener('click', () => openEpgGuide(state.currentChannel));
  }
  if (dom.btnPlayerEpg) {
    dom.btnPlayerEpg.addEventListener('click', (e) => {
      e.stopPropagation();
      openEpgGuide(state.currentChannel);
    });
  }
  if (dom.btnDetailsEpg) {
    dom.btnDetailsEpg.addEventListener('click', () => openEpgGuide(state.currentChannel));
  }
  if (dom.btnCloseEpgModal) {
    dom.btnCloseEpgModal.addEventListener('click', closeEpgGuide);
  }
  if (dom.epgModal) {
    dom.epgModal.addEventListener('click', (e) => {
      if (e.target === dom.epgModal) closeEpgGuide();
    });
  }
  if (dom.epgTabChannels) {
    dom.epgTabChannels.addEventListener('click', () => setEpgMobilePane(false));
  }
  if (dom.epgTabSchedule) {
    dom.epgTabSchedule.addEventListener('click', () => setEpgMobilePane(true));
  }
  if (dom.btnEpgBackChannels) {
    dom.btnEpgBackChannels.addEventListener('click', () => setEpgMobilePane(false));
  }
  if (dom.epgSearchInput) {
    dom.epgSearchInput.addEventListener('input', (e) => {
      epgGuideState.searchQuery = e.target.value || '';
      if (dom.btnClearEpgSearch) {
        dom.btnClearEpgSearch.classList.toggle('hidden', !epgGuideState.searchQuery);
      }
      renderEpgChannels();
    });
  }
  if (dom.btnClearEpgSearch) {
    dom.btnClearEpgSearch.addEventListener('click', () => {
      epgGuideState.searchQuery = '';
      if (dom.epgSearchInput) dom.epgSearchInput.value = '';
      dom.btnClearEpgSearch.classList.add('hidden');
      renderEpgChannels();
    });
  }
  if (dom.epgDayFilters) {
    dom.epgDayFilters.querySelectorAll('.epg-day-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        epgGuideState.dayFilter = pill.dataset.day || 'today';
        dom.epgDayFilters.querySelectorAll('.epg-day-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        renderEpgSchedule();
      });
    });
  }
  if (dom.btnEpgWatch) {
    dom.btnEpgWatch.addEventListener('click', () => {
      if (epgGuideState.selectedChannel) {
        const ch = epgGuideState.selectedChannel;
        closeEpgGuide();
        playChannel(ch);
      }
    });
  }
}

// ============================================================
// Mobile Adaptive Player More Menu
// ============================================================
function togglePlayerMoreMenu() {
  if (!dom.playerMoreMenu || !dom.playerMoreList) return;
  const isHidden = dom.playerMoreMenu.classList.contains('hidden');
  if (!isHidden) {
    dom.playerMoreMenu.classList.add('hidden');
    return;
  }
  const items = [
    { el: dom.btnQuality, label: '📶 Calitate Video', val: dom.btnQuality ? dom.btnQuality.textContent : 'Auto' },
    { el: dom.btnAudioTrack, label: '🎵 Pistă Audio', val: dom.btnAudioTrack ? dom.btnAudioTrack.textContent : 'Audio' },
    { el: dom.btnSubtitles, label: '💬 Subtitrare', val: dom.btnSubtitles ? dom.btnSubtitles.textContent : 'CC' },
    { el: dom.btnServer, label: '🌐 Server Stream', val: dom.btnServer ? dom.btnServer.textContent : 'S1' },
    { el: dom.btnPlayerEpg, label: '📅 Ghid TV / EPG', val: 'Program', always: true },
    { el: dom.btnAspect, label: '📐 Raport Imagine', val: 'Aspect', always: true },
    { el: dom.btnStats, label: '📊 Statistici Flux', val: 'Info', always: true },
    { el: dom.btnReportChannel, label: '⚠ Raportează Canal', val: 'Sesizare', always: true },
  ];
  dom.playerMoreList.innerHTML = '';
  items.forEach(item => {
    if (!item.el) return;
    if (!item.always && item.el.classList.contains('hidden')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'player-more-item';
    btn.innerHTML = `<span>${item.label}</span><span style="color:#00e5ff;font-size:11px;">${item.val}</span>`;
    btn.onclick = () => {
      dom.playerMoreMenu.classList.add('hidden');
      item.el.click();
    };
    dom.playerMoreList.appendChild(btn);
  });
  dom.playerMoreMenu.classList.remove('hidden');
}

// ============================================================
// Filme & Seriale On-Demand (Apple Glassmorphism + Cinejoy.pk + Cloud Sync)
// ============================================================
const moviesState = {
  genre: 'all',
  filterType: 'all',
  catalog: null,
  heroSlides: [],
  heroSlideIdx: 0,
  heroTimer: null,
  searchQuery: '',
  searchTimer: null,
  initializedUi: false,
  playerHls: null,
  activeItem: null,
  activeSeason: 1,
  activeEpisode: 1,
  activeEpisodesList: [],
  sources: [],
  activeSourceIdx: 0,
  subtitles: [],
  activeSubIdx: -1,
  subCues: [],
  subOffsetSec: 0,
  subSize: 'md',
  skipSegments: null,
  consecutiveAutoEps: 0,
  failoverTimer: null,
  progressTimer: null,
  nextEpCancelled: false,
};

function collectAllMovieSources(resolvedData) {
  if (!resolvedData) return [];
  const direct = Array.isArray(resolvedData.sources) ? resolvedData.sources : [];
  const embeds = Array.isArray(resolvedData.embedSources) ? resolvedData.embedSources : [];
  if (!embeds.length && resolvedData.embedFallbackUrl) {
    embeds.push({
      id: 'embed-fallback',
      name: 'Server Embed • Browser',
      provider: 'embed',
      quality: 'Auto / HD',
      type: 'embed',
      embedUrl: resolvedData.embedFallbackUrl,
    });
  }
  return [...direct, ...embeds];
}

function getMoviesWatchlist() {
  try {
    const raw = JSON.parse(localStorage.getItem('flolite_movies_watchlist') || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(x => x && typeof x === 'object' && x.id && x.title);
  } catch {
    return [];
  }
}

function isInMoviesWatchlist(mediaId) {
  return getMoviesWatchlist().some(x => (x.id || x) === mediaId);
}

function toggleMoviesWatchlist(item) {
  if (!item || !item.id) return false;
  let list = getMoviesWatchlist();
  const exists = list.some(x => (x.id || x) === item.id);
  if (exists) {
    list = list.filter(x => (x.id || x) !== item.id);
  } else {
    list.unshift({
      id: item.id,
      tmdbId: item.tmdbId || String(item.id).replace(/^(movie:|series:)/, ''),
      imdbId: item.imdbId || '',
      type: item.type === 'series' ? 'series' : 'movie',
      title: item.title,
      year: Number(item.year || 0),
      rating: String(item.rating || '7.5'),
      genreText: item.genreText || (Array.isArray(item.genres) ? item.genres.join(' • ') : 'Cinema'),
      poster: item.poster || '',
      backdrop: item.backdrop || '',
      overview: item.overview || '',
      updatedAt: Date.now(),
    });
  }
  localStorage.setItem('flolite_movies_watchlist', JSON.stringify(list));
  if (currentBootSessionToken) {
    fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentBootSessionToken}` },
      body: JSON.stringify({ watchlist: list, replace_watchlist: true }),
    }).catch(() => {});
  }
  return !exists;
}

function getMovieProgressEntry(mediaId, season = null, episode = null) {
  const list = getVodProgressList().filter(x => String(x.catalog || '').toUpperCase() === 'MOVIES');
  const matches = list.filter(x => (x.mediaId || x.id) === mediaId);
  if (!matches.length) return null;
  if (season != null && episode != null) {
    return matches.find(x => Number(x.season || 1) === Number(season) && Number(x.episode || x.episodeNumber || 1) === Number(episode)) || null;
  }
  matches.sort((a, b) => (b.updatedAt || b.timestamp || 0) - (a.updatedAt || a.timestamp || 0));
  return matches[0];
}

function getContinueWatchingMovies() {
  try {
    const list = getVodProgressList().filter(x => x && typeof x === 'object' && String(x.catalog || '').toUpperCase() === 'MOVIES');
    const latestByMedia = new Map();
    for (const x of list) {
      const id = x.mediaId || x.id;
      if (!id) continue;
      const prev = latestByMedia.get(id);
      if (!prev || (x.updatedAt || x.timestamp || 0) > (prev.updatedAt || prev.timestamp || 0)) {
        latestByMedia.set(id, x);
      }
    }
    const out = [];
    for (const x of latestByMedia.values()) {
      const pos = Number(x.positionSeconds != null ? x.positionSeconds : Math.floor((x.positionMs || 0) / 1000));
      const dur = Number(x.durationSeconds != null ? x.durationSeconds : Math.floor((x.durationMs || 0) / 1000));
      const pct = dur > 0 ? Math.floor((pos * 100) / dur) : 0;
      if (x.completed || pct >= 92) {
        if (x.type === 'series' && Number(x.episode || 1) > 0) {
          out.push({
            id,
            tmdbId: String(id).replace(/^(movie:|series:)/, ''),
            type: 'series',
            title: x.title || 'Serial',
            poster: x.posterUrl || '',
            backdrop: x.backdropUrl || x.posterUrl || '',
            genreText: x.channel || 'Serial',
            rating: 'HD',
            year: '',
            season: Number(x.season || 1),
            episode: Number(x.episode || 1) + 1,
            progressPct: 5,
            resumeSeconds: 0,
            subtitleLabel: `Urmează S${Number(x.season || 1)} E${Number(x.episode || 1) + 1}`,
          });
        }
        continue;
      }
      if (pos >= 10 || pct >= 1) {
        out.push({
          id,
          tmdbId: String(id).replace(/^(movie:|series:)/, ''),
          type: x.type === 'series' ? 'series' : 'movie',
          title: x.title || 'Film',
          poster: x.posterUrl || '',
          backdrop: x.backdropUrl || x.posterUrl || '',
          genreText: x.channel || (x.type === 'series' ? 'Serial' : 'Film'),
          rating: 'HD',
          year: '',
          season: Number(x.season || 1),
          episode: Number(x.episode || x.episodeNumber || 1),
          progressPct: Math.max(2, Math.min(91, Math.round(pct))),
          resumeSeconds: pos,
          subtitleLabel: x.subtitle || (x.type === 'series' ? `S${x.season || 1} E${x.episode || 1} • ${formatTimeMmSs(pos)}` : `Continuă ${formatTimeMmSs(pos)}`),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function formatTimeMmSs(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function saveMoviesCloudProgress(forceSync = true) {
  const video = document.getElementById('movies-video-player');
  const item = moviesState.activeItem;
  if (!video || !item) return;
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.floor(video.duration) : 0;
  const pos = Number.isFinite(video.currentTime) ? Math.floor(video.currentTime) : 0;
  if (dur <= 0 && pos <= 0) return;
  const pct = dur > 0 ? (pos * 100) / dur : 0;
  const completed = pct >= 92;

  const entry = {
    id: item.id,
    mediaId: item.id,
    type: item.type === 'series' ? 'series' : 'movie',
    title: item.title,
    subtitle: item.type === 'series' ? `S${moviesState.activeSeason} E${moviesState.activeEpisode}` : `${item.year || ''}`,
    videoUrl: '',
    posterUrl: item.poster || '',
    backdropUrl: item.backdrop || item.poster || '',
    catalog: 'MOVIES',
    channel: item.genreText || '',
    season: Number(moviesState.activeSeason || 1),
    episode: Number(moviesState.activeEpisode || 1),
    episodeNumber: Number(moviesState.activeEpisode || 1),
    positionSeconds: pos,
    durationSeconds: dur,
    positionMs: pos * 1000,
    durationMs: dur * 1000,
    completed,
    updatedAt: Date.now(),
    timestamp: Date.now(),
  };

  let list = getVodProgressList().filter(
    x => !(String(x.catalog || '').toUpperCase() === 'MOVIES' && (x.mediaId || x.id) === entry.mediaId && Number(x.season || 1) === entry.season && Number(x.episode || x.episodeNumber || 1) === entry.episode)
  );
  list.unshift(entry);
  list = list.slice(0, 60);
  localStorage.setItem('flolite_vod_progress', JSON.stringify(list));

  if (forceSync && currentBootSessionToken) {
    fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentBootSessionToken}` },
      body: JSON.stringify({ vod_progress: [entry] }),
    }).catch(() => {});
  }
}

function initMoviesToolbarOnce() {
  if (moviesState.initializedUi) return;
  moviesState.initializedUi = true;

  const typeWrap = document.getElementById('movies-type-pills');
  if (typeWrap) {
    typeWrap.querySelectorAll('.movies-genre-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        typeWrap.querySelectorAll('.movies-genre-pill').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        moviesState.filterType = btn.dataset.mtype || 'all';
        moviesState.catalog = null;
        renderMoviesShowcase();
      });
    });
  }

  const pillsWrap = document.getElementById('movies-genre-pills');
  if (pillsWrap) {
    pillsWrap.querySelectorAll('.movies-genre-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        pillsWrap.querySelectorAll('.movies-genre-pill').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        moviesState.genre = btn.dataset.genre || 'all';
        moviesState.catalog = null;
        renderMoviesShowcase();
      });
    });
  }

  const searchInput = document.getElementById('movies-search-input');
  const clearBtn = document.getElementById('btn-clear-movies-search');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim();
      moviesState.searchQuery = q;
      if (clearBtn) clearBtn.classList.toggle('hidden', !q);
      clearTimeout(moviesState.searchTimer);
      moviesState.searchTimer = setTimeout(() => runMoviesSearch(q), 300);
    });
  }
  if (clearBtn && searchInput) {
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      moviesState.searchQuery = '';
      clearBtn.classList.add('hidden');
      runMoviesSearch('');
    });
  }
}

async function runMoviesSearch(query) {
  const box = document.getElementById('movies-search-results');
  const grid = document.getElementById('movies-search-grid');
  const titleEl = document.getElementById('movies-search-title');
  const hero = document.getElementById('movies-hero');
  const swim = document.getElementById('movies-swimlanes');
  if (!box || !grid) return;

  if (!query || query.length < 2) {
    box.classList.add('hidden');
    if (hero) hero.classList.remove('hidden');
    if (swim) swim.classList.remove('hidden');
    return;
  }

  if (hero) hero.classList.add('hidden');
  if (swim) swim.classList.add('hidden');
  box.classList.remove('hidden');
  if (titleEl) titleEl.textContent = `Rezultate pentru „${query}”...`;
  grid.innerHTML = '<div style="color:#94a3b8;font-size:13px;">Se caută în catalog...</div>';

  try {
    const res = await fetch(`/api/movies/search?q=${encodeURIComponent(query)}`);
    const data = await res.json();
    const results = (data && data.results) || [];
    if (titleEl) titleEl.textContent = `Rezultate pentru „${query}” (${results.length})`;
    grid.innerHTML = '';
    if (!results.length) {
      grid.innerHTML = '<div style="color:#94a3b8;font-size:13px;">Niciun film sau serial găsit.</div>';
      return;
    }
    results.forEach(item => grid.appendChild(buildMoviePosterCard(item)));
  } catch {
    grid.innerHTML = '<div style="color:#fca5a5;font-size:13px;">Eroare la căutare. Încearcă din nou.</div>';
  }
}

async function syncMoviesCloudDown() {
  if (!currentBootSessionToken) return;
  try {
    const res = await fetch(`/api/sync?st=${encodeURIComponent(currentBootSessionToken)}`);
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.vod_progress) && data.vod_progress.length) {
      const local = getVodProgressList();
      const mergedMap = new Map();
      for (const x of [...local, ...data.vod_progress]) {
        if (!x) continue;
        const cat = String(x.catalog || '').toUpperCase();
        const mid = String(x.mediaId || x.id || x.title || '').toLowerCase();
        const k = `${cat}::${mid}::${x.season || 1}::${x.episode || x.episodeNumber || 1}`;
        const prev = mergedMap.get(k);
        const ts = Number(x.updatedAt || x.timestamp || 0);
        const pts = prev ? Number(prev.updatedAt || prev.timestamp || 0) : -1;
        if (!prev || ts >= pts) mergedMap.set(k, x);
      }
      const merged = Array.from(mergedMap.values())
        .sort((a, b) => (b.updatedAt || b.timestamp || 0) - (a.updatedAt || a.timestamp || 0))
        .slice(0, 60);
      localStorage.setItem('flolite_vod_progress', JSON.stringify(merged));
    }
    if (Array.isArray(data.watchlist)) {
      localStorage.setItem('flolite_movies_watchlist', JSON.stringify(data.watchlist));
    }
    if (data.prefs) {
      hydrateParentalPrefs(data.prefs);
    }
  } catch {}
}

function updateHeroSlideDisplay() {
  const slides = moviesState.heroSlides || [];
  if (!slides.length) return;
  const idx = ((moviesState.heroSlideIdx % slides.length) + slides.length) % slides.length;
  moviesState.heroSlideIdx = idx;
  const h = slides[idx];
  const heroBg = document.getElementById('movies-hero-backdrop');
  const heroTitle = document.getElementById('movies-hero-title');
  const heroDesc = document.getElementById('movies-hero-desc');
  const heroYear = document.getElementById('movies-hero-year');
  const heroRating = document.getElementById('movies-hero-rating');
  const heroGenre = document.getElementById('movies-hero-genre');
  const btnHeroPlay = document.getElementById('btn-movies-hero-play');
  const btnHeroList = document.getElementById('btn-movies-hero-list');
  const btnHeroInfo = document.getElementById('btn-movies-hero-info');
  const dotsEl = document.getElementById('hero-slide-dots');

  if (heroBg) heroBg.style.backgroundImage = h.backdrop ? `url('${h.backdrop}')` : 'linear-gradient(125deg, #1e293b, #312e81)';
  if (heroTitle) heroTitle.textContent = h.title;
  if (heroDesc) heroDesc.textContent = h.overview || 'Titlu recomandat în catalogul Flo Lite TV.';
  if (heroYear) heroYear.textContent = h.year ? String(h.year) : 'Nou';
  if (heroRating) heroRating.textContent = `★ ${h.rating || '8.0'}`;
  if (heroGenre) heroGenre.textContent = h.genreText || 'Cinema';
  if (dotsEl) dotsEl.textContent = `${idx + 1} / ${slides.length}`;

  const prog = getMovieProgressEntry(h.id);
  if (btnHeroPlay) {
    btnHeroPlay.textContent = (prog && !prog.completed && prog.positionSeconds > 10)
      ? `▶ Continuă de la ${formatTimeMmSs(prog.positionSeconds)}`
      : '▶ Redă';
    btnHeroPlay.onclick = () => startMoviesPlayback(h, prog ? prog.season : 1, prog ? prog.episode : 1, prog && !prog.completed ? prog.positionSeconds : 0);
  }
  const updateHeroListBtn = () => {
    if (btnHeroList) btnHeroList.textContent = isInMoviesWatchlist(h.id) ? '✓ În Lista Mea' : '+ Lista Mea';
  };
  updateHeroListBtn();
  if (btnHeroList) {
    btnHeroList.onclick = () => {
      toggleMoviesWatchlist(h);
      updateHeroListBtn();
      renderMoviesShowcase();
    };
  }
  if (btnHeroInfo) btnHeroInfo.onclick = () => openMovieDetailsModal(h);
}

async function renderMoviesShowcase() {
  initMoviesToolbarOnce();
  const swimEl = document.getElementById('movies-swimlanes');
  if (!swimEl) return;

  if (!moviesState.catalog) {
    swimEl.innerHTML = '<div style="color:#94a3b8;font-size:14px;padding:12px 0;">Se încarcă catalogul Filme & Seriale...</div>';
    try {
      const incAdult = getParentalPrefs().adult_unlocked ? '&include_adult=1' : '';
      const [, data] = await Promise.all([
        syncMoviesCloudDown().catch(() => null),
        fetch(`/api/movies/catalog?genre=${encodeURIComponent(moviesState.genre)}&type=${encodeURIComponent(moviesState.filterType || 'all')}${incAdult}`)
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      if (data && data.ok) moviesState.catalog = data;
    } catch {}
  }

  const cat = moviesState.catalog;
  if (!cat) {
    swimEl.innerHTML = '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;color:#fca5a5;font-size:14px;padding:12px 0;"><span>Nu s-a putut încărca catalogul. Verifică conexiunea.</span><button id="btn-retry-movies-cat" type="button" class="glass-btn-secondary" style="padding:7px 14px;font-size:12px;">🔄 Reîncearcă</button></div>';
    document.getElementById('btn-retry-movies-cat')?.addEventListener('click', () => {
      moviesState.catalog = null;
      renderMoviesShowcase();
    });
    return;
  }

  const slides = (Array.isArray(cat.heroCarousel) && cat.heroCarousel.length)
    ? cat.heroCarousel
    : (cat.hero ? [cat.hero] : (cat.popularMovies || []).slice(0, 5));
  moviesState.heroSlides = slides;
  if (slides.length) {
    updateHeroSlideDisplay();
    const prevBtn = document.getElementById('btn-hero-prev');
    const nextBtn = document.getElementById('btn-hero-next');
    if (prevBtn) prevBtn.onclick = () => { moviesState.heroSlideIdx--; updateHeroSlideDisplay(); };
    if (nextBtn) nextBtn.onclick = () => { moviesState.heroSlideIdx++; updateHeroSlideDisplay(); };
    clearInterval(moviesState.heroTimer);
    if (slides.length > 1) {
      moviesState.heroTimer = setInterval(() => {
        if (state.currentMode === 'movies') {
          moviesState.heroSlideIdx++;
          updateHeroSlideDisplay();
        }
      }, 8000);
    }
  }

  const continueItems = getContinueWatchingMovies();
  const watchlistItems = getMoviesWatchlist();
  const lanes = [];
  if (continueItems.length) lanes.push({ title: '⏱️ Continuă vizionarea', items: continueItems });
  if (watchlistItems.length) lanes.push({ title: '📌 Lista Mea', items: watchlistItems });
  if (moviesState.filterType === 'collections') {
    if (cat.collections && cat.collections.length) lanes.push({ title: '📦 Colecții Celebre (Avengers, John Wick, Harry Potter, Dune)', items: cat.collections });
  } else if (moviesState.filterType === 'top_rated') {
    if (cat.topRated && cat.topRated.length) lanes.push({ title: '⭐ Top IMDb — Cele mai apreciate', items: cat.topRated });
  } else {
    if (cat.topRated && cat.topRated.length && moviesState.filterType === 'all' && moviesState.genre === 'all') {
      lanes.push({ title: '⭐ Top IMDb — Cele mai apreciate', items: cat.topRated });
    }
    if (cat.popularMovies && cat.popularMovies.length) lanes.push({ title: '🔥 Filme Populare', items: cat.popularMovies });
    if (cat.trendingSeries && cat.trendingSeries.length) lanes.push({ title: '📈 Seriale în Tendințe', items: cat.trendingSeries });
    if (cat.collections && cat.collections.length) lanes.push({ title: '📦 Colecții & Francize', items: cat.collections });
    if (cat.recent && cat.recent.length) lanes.push({ title: '✨ Adăugate Recent', items: cat.recent });
  }

  swimEl.innerHTML = '';
  lanes.forEach(lane => {
    const sec = document.createElement('div');
    sec.className = 'movie-lane';
    const h3 = document.createElement('h3');
    h3.className = 'movie-lane-title';
    h3.textContent = lane.title;
    sec.appendChild(h3);

    const row = document.createElement('div');
    row.className = 'movie-lane-row';
    lane.items.forEach(item => {
      try {
        if (item && item.title) row.appendChild(buildMoviePosterCard(item));
      } catch {}
    });
    sec.appendChild(row);
    swimEl.appendChild(sec);
  });
}

function buildMoviePosterCard(item) {
  const card = document.createElement('div');
  card.className = 'movie-card';
  const posterStyle = item.poster
    ? `background-image:url('${item.poster}');`
    : 'background:linear-gradient(155deg, #1e293b, #0f172a);';
  const subTxt = item.subtitleLabel || `${item.year || ''} • ${(item.genreText || 'Cinema').split('•')[0].trim()}`;
  const progEntry = item.progressPct != null ? item.progressPct : (() => {
    const p = getMovieProgressEntry(item.id);
    if (!p || p.completed || !p.durationSeconds) return 0;
    const pct = Math.round((p.positionSeconds * 100) / p.durationSeconds);
    return (pct >= 3 && pct < 92) ? pct : 0;
  })();

  card.innerHTML = `
    <div class="movie-poster" style="${posterStyle}">
      <div class="movie-poster-scrim"></div>
      <span class="movie-poster-badge">${item.type === 'series' ? 'SERIAL' : 'FILM'} • ★${escapeHtml(item.rating || '7.5')}</span>
      <div class="movie-poster-title">${escapeHtml(item.title)}</div>
      <div class="movie-poster-meta">${escapeHtml(subTxt)}</div>
      ${progEntry > 0 ? `<div class="movie-progress-track"><div class="movie-progress-fill" style="width:${progEntry}%"></div></div>` : ''}
    </div>
  `;
  card.onclick = () => {
    if (item.resumeSeconds > 0) {
      startMoviesPlayback(item, item.season || 1, item.episode || 1, item.resumeSeconds);
    } else {
      openMovieDetailsModal(item);
    }
  };
  return card;
}

async function openMovieDetailsModal(baseItem) {
  const modal = document.getElementById('movies-modal');
  const body = document.getElementById('movies-modal-body');
  const closeBtn = document.getElementById('btn-close-movies-modal');
  if (!modal || !body || !baseItem) return;

  if (closeBtn) closeBtn.onclick = () => modal.classList.add('hidden');
  modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };
  modal.classList.remove('hidden');

  let item = { ...baseItem };
  let seasons = [];
  let episodes = [];
  let similarItems = [];
  let activeSeason = Number(baseItem.season || 1);
  let resolvedCache = null;

  body.innerHTML = '<div style="padding:36px;text-align:center;color:#94a3b8;">Se încarcă detaliile...</div>';

  const loadSeasonData = async (sNum) => {
    const tmdbId = item.tmdbId || String(item.id).replace(/^(movie:|series:)/, '');
    const res = await fetch(`/api/movies/details?type=${item.type}&id=${encodeURIComponent(tmdbId)}&season=${sNum}`);
    const data = await res.json();
    if (data && data.ok) {
      if (data.item) item = { ...item, ...data.item };
      if (Array.isArray(data.seasons) && data.seasons.length) seasons = data.seasons;
      if (Array.isArray(data.episodes)) episodes = data.episodes;
      if (Array.isArray(data.similar)) similarItems = data.similar;
    }
  };

  try {
    await loadSeasonData(activeSeason);
  } catch {}

  const renderModalContent = () => {
    const inList = isInMoviesWatchlist(item.id);
    const prog = getMovieProgressEntry(item.id, item.type === 'series' ? activeSeason : null, item.type === 'series' ? null : null) || getMovieProgressEntry(item.id);
    const hasResume = prog && !prog.completed && prog.positionSeconds > 10;
    const playLabel = hasResume
      ? `▶ Continuă de la ${formatTimeMmSs(prog.positionSeconds)}`
      : '▶ Redă';

    const posterBg = item.poster
      ? `background-image:url('${item.poster}');`
      : 'background:linear-gradient(155deg, #1e293b, #0f172a);';

    const episodesHtml = item.type === 'series' ? `
      <div class="season-pills">
        ${(seasons.length ? seasons : [{ seasonNumber: 1, name: 'Sezonul 1' }]).map(s =>
          `<button type="button" class="season-pill ${Number(s.seasonNumber) === Number(activeSeason) ? 'active' : ''}" data-season="${Number(s.seasonNumber)}">${escapeHtml(s.name || 'Sezonul ' + s.seasonNumber)}</button>`
        ).join('')}
      </div>
      <div class="episode-glass-list">
        ${episodes.map(ep => {
          const epProg = getMovieProgressEntry(item.id, activeSeason, ep.episodeNumber);
          const watched = epProg && (epProg.completed || (epProg.durationSeconds > 0 && (epProg.positionSeconds * 100) / epProg.durationSeconds >= 92));
          return `
            <div class="episode-glass-row ${watched ? 'watched' : ''}" data-ep="${Number(ep.episodeNumber)}">
              <div class="ep-thumb-wrap">
                ${ep.still ? `<img src="${escapeHtml(ep.still)}" alt="" loading="lazy">` : ''}
                ${watched ? '<span class="ep-watched-badge">✓ Vizionat</span>' : ''}
              </div>
              <div class="ep-meta-col">
                <div class="ep-meta-title">${Number(ep.episodeNumber)}. ${escapeHtml(ep.name)} <span style="color:#94a3b8;font-weight:500;">(${Number(ep.runtime || 45)} min)</span></div>
                <div class="ep-meta-desc">${escapeHtml(ep.overview || 'Episod din sezonul curent.')}</div>
              </div>
              <button type="button" class="glass-btn-secondary movie-ep-play" data-ep="${Number(ep.episodeNumber)}" style="padding:7px 12px;font-size:12px;">▶</button>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    body.innerHTML = `
      <div class="movies-modal-hero">
        <div class="movies-modal-poster" style="${posterBg}">
          <div class="movie-poster-scrim"></div>
          <span style="position:relative;z-index:1;">${escapeHtml(item.title)}</span>
        </div>
        <div class="movies-modal-info">
          <div class="movies-hero-badges">
            ${item.year ? `<span class="glass-pill">${escapeHtml(item.year)}</span>` : ''}
            <span class="glass-pill">★ ${escapeHtml(item.rating || '7.5')}</span>
            ${item.runtime ? `<span class="glass-pill">${escapeHtml(item.runtime)} min</span>` : ''}
            <span class="glass-pill">${escapeHtml(item.genreText || 'Cinema')}</span>
          </div>
          <h2>${escapeHtml(item.title)}</h2>
          <p class="movies-modal-synopsis">${escapeHtml(item.overview || 'Descriere indisponibilă pentru acest titlu.')}</p>
          <div class="movies-hero-actions">
            <button id="btn-modal-movie-play" type="button" class="glass-btn-primary">${playLabel}</button>
            <button id="btn-modal-movie-list" type="button" class="glass-btn-secondary">${inList ? '✓ În Lista Mea' : '+ Lista Mea'}</button>
            <button id="btn-modal-movie-sources" type="button" class="glass-btn-secondary">⚡ Surse / Servere</button>
          </div>
          <div id="movie-sources-panel" class="sources-plug-panel hidden">
            <strong>⚡ Selectează Server / Calitate:</strong>
            <div id="movie-sources-list" style="margin-top:8px;display:flex;flex-direction:column;gap:6px;">Se încarcă sursele...</div>
          </div>
        </div>
      </div>
      ${episodesHtml}
      ${similarItems.length ? '<div class="similar-strip-hdr">🎯 Titluri Similare</div><div class="movie-lane-row" id="modal-similar-row"></div>' : ''}
    `;

    const simRow = document.getElementById('modal-similar-row');
    if (simRow && similarItems.length) {
      similarItems.forEach(sim => simRow.appendChild(buildMoviePosterCard(sim)));
    }

    const playBtn = document.getElementById('btn-modal-movie-play');
    if (playBtn) {
      playBtn.onclick = () => {
        modal.classList.add('hidden');
        const targetS = item.type === 'series' ? (hasResume ? prog.season : activeSeason) : 1;
        const targetE = item.type === 'series' ? (hasResume ? prog.episode : (episodes[0] ? episodes[0].episodeNumber : 1)) : 1;
        startMoviesPlayback(item, targetS, targetE, hasResume ? prog.positionSeconds : 0, episodes);
      };
    }

    const listBtn = document.getElementById('btn-modal-movie-list');
    if (listBtn) {
      listBtn.onclick = () => {
        toggleMoviesWatchlist(item);
        renderModalContent();
        renderMoviesShowcase();
      };
    }

    const srcBtn = document.getElementById('btn-modal-movie-sources');
    const srcPanel = document.getElementById('movie-sources-panel');
    const srcListEl = document.getElementById('movie-sources-list');
    if (srcBtn && srcPanel && srcListEl) {
      srcBtn.onclick = async () => {
        srcPanel.classList.toggle('hidden');
        if (srcPanel.classList.contains('hidden')) return;
        if (!resolvedCache) {
          try {
            const epNum = item.type === 'series' ? (episodes[0] ? episodes[0].episodeNumber : 1) : 1;
            const res = await fetch(`/api/movies/resolve?st=${encodeURIComponent(currentBootSessionToken)}&type=${item.type}&tmdbId=${encodeURIComponent(item.tmdbId)}&imdbId=${encodeURIComponent(item.imdbId || '')}&season=${activeSeason}&episode=${epNum}`);
            resolvedCache = await res.json();
          } catch {}
        }
        const srcs = collectAllMovieSources(resolvedCache);
        srcListEl.innerHTML = '';
        if (!srcs.length) {
          srcListEl.innerHTML = '<div style="color:#fca5a5;">Nicio sursă disponibilă momentan.</div>';
          return;
        }
        srcs.forEach((s, idx) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'movies-popover-item';
          b.innerHTML = `<span>${s.name}</span><span style="color:#00e5ff;font-size:11px;">${s.quality}</span>`;
          b.onclick = () => {
            modal.classList.add('hidden');
            startMoviesPlayback(item, activeSeason, item.type === 'series' ? (episodes[0] ? episodes[0].episodeNumber : 1) : 1, 0, episodes, idx);
          };
          srcListEl.appendChild(b);
        });
      };
    }

    body.querySelectorAll('.season-pill').forEach(pill => {
      pill.onclick = async () => {
        activeSeason = Number(pill.dataset.season || 1);
        await loadSeasonData(activeSeason);
        renderModalContent();
      };
    });

    body.querySelectorAll('.episode-glass-row').forEach(row => {
      row.onclick = () => {
        const epNum = Number(row.dataset.ep || 1);
        const epProg = getMovieProgressEntry(item.id, activeSeason, epNum);
        const resume = epProg && !epProg.completed ? epProg.positionSeconds : 0;
        modal.classList.add('hidden');
        startMoviesPlayback(item, activeSeason, epNum, resume, episodes);
      };
    });
  };

  renderModalContent();
}

async function startMoviesPlayback(item, season = 1, episode = 1, resumeSeconds = 0, episodesList = [], preferredSourceIdx = 0, isAutoNext = false) {
  if (item && item.adult && !getParentalPrefs().adult_unlocked) {
    promptWebAdultPin(() => startMoviesPlayback(item, season, episode, resumeSeconds, episodesList, preferredSourceIdx, isAutoNext));
    return;
  }
  if (!isAutoNext) moviesState.consecutiveAutoEps = 0;
  const overlay = document.getElementById('movies-player-overlay');
  const video = document.getElementById('movies-video-player');
  const embedFrame = document.getElementById('movies-embed-frame');
  const statusBox = document.getElementById('movies-player-status');
  const statusTxt = document.getElementById('movies-player-status-text');
  const mpTitle = document.getElementById('mp-title');
  const mpSub = document.getElementById('mp-subtitle');
  const nextCard = document.getElementById('movies-next-ep-card');
  if (!overlay || !video) return;

  // Pause Live TV / Radio cleanly
  destroyActivePlayers();
  if (dom.video) dom.video.pause();

  moviesState.activeItem = item;
  moviesState.activeSeason = Number(season || 1);
  moviesState.activeEpisode = Number(episode || 1);
  moviesState.activeEpisodesList = episodesList || [];
  moviesState.nextEpCancelled = false;
  if (nextCard) nextCard.classList.add('hidden');

  if (mpTitle) mpTitle.textContent = item.title;
  if (mpSub) mpSub.textContent = item.type === 'series' ? `Sezonul ${moviesState.activeSeason} • Episodul ${moviesState.activeEpisode}` : `${item.year || ''} • ${item.genreText || 'Film'}`;
  const stage = document.getElementById('movies-player-stage');
  if (stage) stage.classList.remove('embed-mode');
  if (embedFrame) { embedFrame.src = ''; embedFrame.classList.add('hidden'); }
  video.classList.remove('hidden');
  if (statusBox) statusBox.classList.remove('hidden');
  if (statusTxt) statusTxt.textContent = 'Se rezolvă sursele de streaming și subtitrările...';

  overlay.classList.remove('hidden');
  bindMoviesPlayerControlsOnce();

  try {
    if (item.type === 'series' && !moviesState.activeEpisodesList.length) {
      const det = await fetch(`/api/movies/details?type=series&id=${encodeURIComponent(item.tmdbId)}&season=${moviesState.activeSeason}`).then(r => r.json()).catch(() => null);
      if (det && Array.isArray(det.episodes)) moviesState.activeEpisodesList = det.episodes;
    }

    const res = await fetch(`/api/movies/resolve?st=${encodeURIComponent(currentBootSessionToken)}&type=${item.type}&tmdbId=${encodeURIComponent(item.tmdbId)}&imdbId=${encodeURIComponent(item.imdbId || '')}&season=${moviesState.activeSeason}&episode=${moviesState.activeEpisode}`);
    const data = await res.json();
    if (res.status === 403) {
      if (statusTxt) statusTxt.textContent = (data && data.error) || 'Sesiune expirată. Activează sau reîmprospătează contul.';
      return;
    }
    moviesState.sources = collectAllMovieSources(data);
    moviesState.subtitles = (data && data.subtitles) || [];
    moviesState.skipSegments = (data && data.skipSegments) || null;
    moviesState.embedFallbackUrl = (data && data.embedFallbackUrl) || '';

    renderMoviesSourceMenu();
    renderMoviesSubtitleMenu();

    // Auto-select Romanian subtitle with fallback to English
    const roIdx = moviesState.subtitles.findIndex(s => s.lang === 'ro');
    const enIdx = moviesState.subtitles.findIndex(s => s.lang === 'en');
    const bestSubIdx = roIdx >= 0 ? roIdx : enIdx;
    if (bestSubIdx >= 0) {
      await selectMovieSubtitle(bestSubIdx);
    } else {
      moviesState.activeSubIdx = -1;
      moviesState.subCues = [];
    }

    if (moviesState.sources.length) {
      playMovieSourceIndex(Math.min(preferredSourceIdx, moviesState.sources.length - 1), resumeSeconds);
    } else {
      if (statusTxt) statusTxt.textContent = 'Nicio sursă disponibilă pentru acest titlu.';
    }
  } catch (err) {
    if (statusTxt) statusTxt.textContent = 'Eroare la încărcarea surselor. Încearcă din nou.';
  }
}

function playMovieSourceIndex(idx, resumeSeconds = 0) {
  const stage = document.getElementById('movies-player-stage');
  const video = document.getElementById('movies-video-player');
  const statusBox = document.getElementById('movies-player-status');
  const statusTxt = document.getElementById('movies-player-status-text');
  const srcPill = document.getElementById('mp-source-pill');
  const embedFrame = document.getElementById('movies-embed-frame');
  if (!video || !moviesState.sources[idx]) return;

  clearTimeout(moviesState.failoverTimer);
  if (moviesState.playerHls) {
    try { moviesState.playerHls.destroy(); } catch {}
    moviesState.playerHls = null;
  }

  moviesState.activeSourceIdx = idx;
  const src = moviesState.sources[idx];
  if (srcPill) srcPill.textContent = `${src.name} ▾`;

  if (src.type === 'embed' && embedFrame) {
    if (stage) stage.classList.add('embed-mode');
    if (statusBox) statusBox.classList.add('hidden');
    try { video.pause(); video.removeAttribute('src'); } catch {}
    video.classList.add('hidden');
    embedFrame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-presentation');
    embedFrame.setAttribute('referrerpolicy', 'origin');
    embedFrame.src = src.embedUrl || moviesState.embedFallbackUrl;
    embedFrame.classList.remove('hidden');
    renderMoviesSourceMenu();
    return;
  }

  if (stage) stage.classList.remove('embed-mode');
  if (embedFrame) { embedFrame.src = ''; embedFrame.classList.add('hidden'); }
  video.classList.remove('hidden');
  if (statusBox) statusBox.classList.remove('hidden');
  if (statusTxt) statusTxt.textContent = `Se conectează la ${src.name}...`;

  let manifestParsed = false;
  let videoPlaying = false;
  let resumeApplied = false;
  const applyResumeSeek = () => {
    if (resumeApplied || resumeSeconds <= 5) return;
    if (Number.isFinite(video.duration) && video.duration > resumeSeconds + 3) {
      resumeApplied = true;
      video.currentTime = resumeSeconds;
    }
  };
  const handleFailover = (forceOnFatal = false) => {
    if (videoPlaying || (!forceOnFatal && manifestParsed)) return;
    clearTimeout(moviesState.failoverTimer);
    if (idx + 1 < moviesState.sources.length) {
      showAspectToast(`⚡ ${src.name} nu răspunde — comutare automată pe serverul următor...`);
      playMovieSourceIndex(idx + 1, resumeSeconds);
    } else {
      if (statusTxt) statusTxt.textContent = 'Toate serverele au expirat. Încearcă alt titlu sau server.';
    }
  };

  // 15-second auto-failover timeout
  moviesState.failoverTimer = setTimeout(() => handleFailover(false), 15000);

  const markPlaying = () => {
    videoPlaying = true;
    clearTimeout(moviesState.failoverTimer);
    if (statusBox) statusBox.classList.add('hidden');
    applyResumeSeek();
  };
  video.addEventListener('playing', markPlaying, { once: true });
  video.addEventListener('loadedmetadata', applyResumeSeek, { once: true });

  const onReadyToPlay = () => {
    manifestParsed = true;
    clearTimeout(moviesState.failoverTimer);
    if (statusBox) statusBox.classList.add('hidden');
    applyResumeSeek();
    video.play().catch(() => {});
  };

  const streamUrl = src.proxyUrl || src.directUrl;
  if (typeof Hls !== 'undefined' && Hls.isSupported() && src.type !== 'mp4') {
    const hls = new Hls({
      enableWorker: true,
      maxBufferLength: 30,
      startPosition: resumeSeconds > 5 ? resumeSeconds : -1,
      manifestLoadingTimeOut: 15000,
      levelLoadingTimeOut: 15000,
      fragLoadingTimeOut: 20000,
    });
    moviesState.playerHls = hls;
    hls.loadSource(streamUrl);
    hls.attachMedia(video);
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
      try {
        const tracks = hls.audioTracks || [];
        const enIdx = tracks.findIndex(t => {
          const l = String(t.lang || '').toLowerCase();
          const n = String(t.name || '').toLowerCase();
          return l === 'en' || l === 'eng' || n.includes('english') || n.includes('eng');
        });
        if (enIdx >= 0 && hls.audioTrack !== enIdx) hls.audioTrack = enIdx;
      } catch {}
    });
    hls.on(Hls.Events.MANIFEST_PARSED, onReadyToPlay);
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (data && data.fatal) handleFailover(video.currentTime < 2);
    });
  } else {
    video.src = streamUrl;
    video.onloadedmetadata = onReadyToPlay;
    video.onerror = () => handleFailover(true);
  }

  clearInterval(moviesState.progressTimer);
  moviesState.progressTimer = setInterval(() => saveMoviesCloudProgress(true), 15000);
}

function parseVttCues(vttText) {
  const cues = [];
  const blocks = String(vttText || '').replace(/\r\n/g, '\n').split(/\n\n+/);
  const toSec = (t) => {
    const p = t.trim().replace(',', '.').split(':');
    if (p.length === 3) return Number(p[0]) * 3600 + Number(p[1]) * 60 + Number(p[2]);
    if (p.length === 2) return Number(p[0]) * 60 + Number(p[1]);
    return 0;
  };
  for (const blk of blocks) {
    const lines = blk.split('\n').map(l => l.trim()).filter(Boolean);
    const timeLineIdx = lines.findIndex(l => l.includes('-->'));
    if (timeLineIdx < 0) continue;
    const [a, b] = lines[timeLineIdx].split('-->');
    const start = toSec(a);
    const end = toSec((b || '').split(' ')[0]);
    const text = lines.slice(timeLineIdx + 1).join('\n').replace(/<[^>]+>/g, '');
    if (text && end > start) cues.push({ start, end, text });
  }
  return cues;
}

async function selectMovieSubtitle(idx) {
  moviesState.activeSubIdx = idx;
  const cueEl = document.getElementById('movies-sub-cue');
  if (idx < 0 || !moviesState.subtitles[idx]) {
    moviesState.subCues = [];
    if (cueEl) cueEl.classList.add('hidden');
    renderMoviesSubtitleMenu();
    return;
  }
  try {
    const sub = moviesState.subtitles[idx];
    const txt = await fetch(sub.vttUrl).then(r => r.text());
    moviesState.subCues = parseVttCues(txt);
    renderMoviesSubtitleMenu();
  } catch {
    moviesState.subCues = [];
  }
}

function renderMoviesSubtitleMenu() {
  const listEl = document.getElementById('movies-sub-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  const offBtn = document.createElement('button');
  offBtn.type = 'button';
  offBtn.className = `movies-popover-item ${moviesState.activeSubIdx < 0 ? 'active' : ''}`;
  offBtn.textContent = '🚫 Fără subtitrare';
  offBtn.onclick = () => selectMovieSubtitle(-1);
  listEl.appendChild(offBtn);

  moviesState.subtitles.forEach((s, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `movies-popover-item ${moviesState.activeSubIdx === idx ? 'active' : ''}`;
    b.textContent = s.label;
    b.onclick = () => selectMovieSubtitle(idx);
    listEl.appendChild(b);
  });
}

function renderMoviesSourceMenu() {
  const listEl = document.getElementById('movies-src-list');
  if (!listEl) return;
  listEl.innerHTML = '';
  moviesState.sources.forEach((s, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `movies-popover-item ${moviesState.activeSourceIdx === idx ? 'active' : ''}`;
    b.innerHTML = `<span>${s.name}</span><span style="color:#00e5ff;font-size:11px;">${s.quality}</span>`;
    b.onclick = () => {
      const video = document.getElementById('movies-video-player');
      const cur = video ? Math.floor(video.currentTime || 0) : 0;
      document.getElementById('movies-src-menu')?.classList.add('hidden');
      playMovieSourceIndex(idx, cur);
      renderMoviesSourceMenu();
    };
    listEl.appendChild(b);
  });
}

let moviesPlayerBound = false;
function bindMoviesPlayerControlsOnce() {
  if (moviesPlayerBound) return;
  moviesPlayerBound = true;

  const overlay = document.getElementById('movies-player-overlay');
  const video = document.getElementById('movies-video-player');
  const seekBar = document.getElementById('mp-seek-bar');
  const curEl = document.getElementById('mp-time-cur');
  const durEl = document.getElementById('mp-time-dur');
  const playBtn = document.getElementById('btn-mp-play');
  const rewBtn = document.getElementById('btn-mp-rew');
  const fwdBtn = document.getElementById('btn-mp-fwd');
  const muteBtn = document.getElementById('btn-mp-mute');
  const aspectBtn = document.getElementById('btn-mp-aspect');
  const subBtn = document.getElementById('btn-mp-sub');
  const srcBtn = document.getElementById('btn-mp-src');
  const fsBtn = document.getElementById('btn-mp-fs');
  const backBtn = document.getElementById('btn-mp-back');
  const subMenu = document.getElementById('movies-sub-menu');
  const srcMenu = document.getElementById('movies-src-menu');
  const cueEl = document.getElementById('movies-sub-cue');
  const nextCard = document.getElementById('movies-next-ep-card');
  const nextLbl = document.getElementById('next-ep-countdown-lbl');
  const nextTitle = document.getElementById('next-ep-title');
  const btnNextNow = document.getElementById('btn-mp-next-now');
  const btnNextCancel = document.getElementById('btn-mp-next-cancel');

  const closePlayer = () => {
    saveMoviesCloudProgress(true);
    clearTimeout(moviesState.failoverTimer);
    clearInterval(moviesState.progressTimer);
    if (moviesState.playerHls) {
      try { moviesState.playerHls.destroy(); } catch {}
      moviesState.playerHls = null;
    }
    const stage = document.getElementById('movies-player-stage');
    if (stage) stage.classList.remove('embed-mode');
    if (video) { video.pause(); video.removeAttribute('src'); }
    const ef = document.getElementById('movies-embed-frame');
    if (ef) { ef.src = ''; ef.classList.add('hidden'); }
    srcMenu?.classList.add('hidden');
    subMenu?.classList.add('hidden');
    if (overlay) overlay.classList.add('hidden');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    renderMoviesShowcase();
  };

  if (backBtn) backBtn.onclick = closePlayer;
  if (playBtn && video) playBtn.onclick = () => { if (video.paused) video.play(); else { video.pause(); saveMoviesCloudProgress(true); } };
  if (rewBtn && video) rewBtn.onclick = () => { video.currentTime = Math.max(0, (video.currentTime || 0) - 10); };
  if (fwdBtn && video) fwdBtn.onclick = () => { video.currentTime = Math.min(video.duration || 99999, (video.currentTime || 0) + 10); };
  if (muteBtn && video) muteBtn.onclick = () => { video.muted = !video.muted; muteBtn.textContent = video.muted ? '🔇' : '🔊'; };
  if (aspectBtn && video) {
    const arModes = [
      { fit: 'contain', label: '📐 Original' },
      { fit: 'cover', label: '📐 Zoom' },
      { fit: 'fill', label: '📐 Extins' },
    ];
    let arIdx = 0;
    aspectBtn.onclick = () => {
      arIdx = (arIdx + 1) % arModes.length;
      video.style.objectFit = arModes[arIdx].fit;
      aspectBtn.textContent = arModes[arIdx].label;
      showAspectToast(`Raport Aspect: ${arModes[arIdx].label.replace('📐 ', '')}`);
    };
  }
  if (fsBtn && overlay) fsBtn.onclick = () => {
    if (!document.fullscreenElement) overlay.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  };
  if (subBtn && subMenu) subBtn.onclick = () => { srcMenu?.classList.add('hidden'); subMenu.classList.toggle('hidden'); };
  if (srcBtn && srcMenu) srcBtn.onclick = () => { subMenu?.classList.add('hidden'); srcMenu.classList.toggle('hidden'); };
  document.getElementById('mp-source-pill')?.addEventListener('click', () => {
    if (!srcMenu) return;
    subMenu?.classList.add('hidden');
    srcMenu.classList.toggle('hidden');
  });
  document.getElementById('btn-close-mp-sub')?.addEventListener('click', () => subMenu?.classList.add('hidden'));
  document.getElementById('btn-close-mp-src')?.addEventListener('click', () => srcMenu?.classList.add('hidden'));

  document.querySelectorAll('[data-subsize]').forEach(btn => {
    btn.addEventListener('click', () => {
      moviesState.subSize = btn.dataset.subsize || 'md';
      document.querySelectorAll('[data-subsize]').forEach(b => b.classList.toggle('active', b === btn));
      if (cueEl) cueEl.className = `movies-sub-cue sub-size-${moviesState.subSize}` + (cueEl.textContent ? '' : ' hidden');
    });
  });

  const updateOffsetDisplay = () => {
    const el = document.getElementById('mp-sub-offset-val');
    if (el) el.textContent = `${moviesState.subOffsetSec >= 0 ? '+' : ''}${moviesState.subOffsetSec.toFixed(1)}s`;
  };
  document.getElementById('btn-sub-delay-minus')?.addEventListener('click', () => { moviesState.subOffsetSec -= 0.5; updateOffsetDisplay(); });
  document.getElementById('btn-sub-delay-plus')?.addEventListener('click', () => { moviesState.subOffsetSec += 0.5; updateOffsetDisplay(); });

  if (seekBar && video) {
    seekBar.addEventListener('input', () => {
      if (video.duration > 0) video.currentTime = (Number(seekBar.value) / 100) * video.duration;
    });
  }

  const playNextEpisode = (autoAdvance = false) => {
    if (!moviesState.activeItem || moviesState.activeItem.type !== 'series') return;
    const nextEpNum = Number(moviesState.activeEpisode) + 1;
    const hasNext = moviesState.activeEpisodesList.some(e => Number(e.episodeNumber) === nextEpNum);
    if (!hasNext) return;
    if (autoAdvance) {
      moviesState.consecutiveAutoEps++;
      if (moviesState.consecutiveAutoEps >= 3) {
        showStillWatchingPrompt(
          `Ai vizionat 3 episoade la rând din „${moviesState.activeItem.title}”. Continui cu E${nextEpNum}?`,
          () => {
            saveMoviesCloudProgress(true);
            startMoviesPlayback(moviesState.activeItem, moviesState.activeSeason, nextEpNum, 0, moviesState.activeEpisodesList, 0, true);
          },
          () => closePlayer()
        );
        return;
      }
    }
    saveMoviesCloudProgress(true);
    startMoviesPlayback(moviesState.activeItem, moviesState.activeSeason, nextEpNum, 0, moviesState.activeEpisodesList, 0, autoAdvance);
  };
  if (btnNextNow) btnNextNow.onclick = () => playNextEpisode(false);
  if (btnNextCancel) btnNextCancel.onclick = () => { moviesState.nextEpCancelled = true; nextCard?.classList.add('hidden'); };

  const skipBtn = document.getElementById('btn-mp-skip-intro');
  if (skipBtn && video) {
    skipBtn.onclick = () => {
      if (moviesState.skipSegments && moviesState.skipSegments.introEnd > 0) {
        video.currentTime = moviesState.skipSegments.introEnd;
        skipBtn.classList.add('hidden');
      }
    };
  }

  if (video) {
    video.addEventListener('play', () => { if (playBtn) playBtn.textContent = '⏸'; });
    video.addEventListener('pause', () => { if (playBtn) playBtn.textContent = '▶'; saveMoviesCloudProgress(true); });
    video.addEventListener('timeupdate', () => {
      const cur = video.currentTime || 0;
      const dur = video.duration || 0;
      if (curEl) curEl.textContent = formatTimeMmSs(cur);
      if (durEl) durEl.textContent = formatTimeMmSs(dur);
      if (seekBar && dur > 0) seekBar.value = String((cur / dur) * 100);

      // Render active subtitle cue with sync offset
      if (cueEl && moviesState.subCues.length && moviesState.activeSubIdx >= 0) {
        const adj = cur - moviesState.subOffsetSec;
        const cue = moviesState.subCues.find(c => adj >= c.start && adj <= c.end);
        if (cue) {
          cueEl.textContent = cue.text;
          cueEl.className = `movies-sub-cue sub-size-${moviesState.subSize}`;
        } else {
          cueEl.classList.add('hidden');
        }
      }

      // Skip Intro button visibility (TheIntroDB)
      const skipBtnEl = document.getElementById('btn-mp-skip-intro');
      if (skipBtnEl && moviesState.skipSegments && moviesState.skipSegments.introStart >= 0 && moviesState.skipSegments.introEnd > moviesState.skipSegments.introStart) {
        const inIntro = cur >= moviesState.skipSegments.introStart && cur < moviesState.skipSegments.introEnd - 1;
        skipBtnEl.classList.toggle('hidden', !inIntro);
      } else if (skipBtnEl) {
        skipBtnEl.classList.add('hidden');
      }

      // 15s before end -> Auto-Play Next Episode Card for series
      if (moviesState.activeItem && moviesState.activeItem.type === 'series' && dur > 60 && !moviesState.nextEpCancelled) {
        const rem = Math.ceil(dur - cur);
        const nextEpObj = moviesState.activeEpisodesList.find(e => Number(e.episodeNumber) === Number(moviesState.activeEpisode) + 1);
        if (nextEpObj && rem <= 15 && rem > 0 && nextCard) {
          nextCard.classList.remove('hidden');
          if (nextLbl) nextLbl.textContent = `Următorul episod în ${rem}s...`;
          if (nextTitle) nextTitle.textContent = `E${nextEpObj.episodeNumber}: ${nextEpObj.name}`;
        }
      }
    });
    video.addEventListener('ended', () => {
      saveMoviesCloudProgress(true);
      if (moviesState.activeItem && moviesState.activeItem.type === 'series' && !moviesState.nextEpCancelled) {
        playNextEpisode(true);
      }
    });
  }
}

// Start
init();
