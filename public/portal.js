const state = {
  tab: 'login',
  token: localStorage.getItem('flolite_session_token') || '',
  account: null,
  pay: {
    code: localStorage.getItem('flolite_account_code') || '',
    plan: 'family',
    duration: '1m',
    promo: '',
    loadedAccount: null,
  },
};

const PLAN_CONFIG = {
  solo: {
    key: 'solo',
    name: 'Solo',
    devices: 1,
    durations: [
      { key: '1m', label: '1 Lună', days: 30, ron: 19, eur: '3.80', note: '' },
      { key: '3m', label: '3 Luni', days: 90, ron: 49, eur: '9.80', note: '~16 lei/lună' },
      { key: '12m', label: '12 Luni', days: 365, ron: 169, eur: '33.80', note: '~14 lei/lună' },
    ],
  },
  family: {
    key: 'family',
    name: 'Family',
    devices: 5,
    durations: [
      { key: '1m', label: '1 Lună', days: 30, ron: 29, eur: '5.80', note: '' },
      { key: '3m', label: '3 Luni', days: 90, ron: 75, eur: '15.00', note: '25 lei/lună' },
      { key: '6m', label: '6 Luni', days: 180, ron: 139, eur: '27.80', note: '~23 lei/lună • 1 lună gratis' },
      { key: '12m', label: '12 Luni', days: 365, ron: 249, eur: '49.80', note: '~21 lei/lună • >3 luni gratis' },
    ],
  },
  founding: {
    key: 'founding',
    name: 'Family FONDATOR',
    devices: 5,
    durations: [
      { key: '1m', label: '1 Lună', days: 30, ron: 19, eur: '3.80', note: '19 lei/lună blocat' },
      { key: '3m', label: '3 Luni', days: 90, ron: 57, eur: '11.40', note: '19 lei/lună blocat' },
      { key: '6m', label: '6 Luni', days: 180, ron: 114, eur: '22.80', note: '19 lei/lună blocat' },
      { key: '12m', label: '12 Luni', days: 365, ron: 228, eur: '45.60', note: '19 lei/lună blocat' },
    ],
  },
};

const bannerEl = document.getElementById('portal-banner');
const accSummaryEl = document.getElementById('account-summary');
const accCodeEl = document.getElementById('acc-code');
const accBadgeEl = document.getElementById('acc-badge');
const accIdentEl = document.getElementById('acc-ident');
const accPlanEl = document.getElementById('acc-plan');
const accExpiryEl = document.getElementById('acc-expiry');
const navAccCodeEl = document.getElementById('nav-acc-code');

const panelAuth = document.getElementById('panel-auth');
const panelDevices = document.getElementById('panel-devices');
const panelLinkTv = document.getElementById('panel-linktv');
const panelParental = document.getElementById('panel-parental');
const panelPay = document.getElementById('panel-pay');

const authIdentInp = document.getElementById('auth-ident');
const authPinInp = document.getElementById('auth-pin');
const btnAuthSubmit = document.getElementById('btn-auth-submit');
const loginLimitBox = document.getElementById('login-limit-box');
const loginLimitList = document.getElementById('login-limit-list');

function notifyAuthChanged() {
  window.dispatchEvent(new CustomEvent('flolite:auth-changed', { detail: { account: state.account, token: state.token } }));
}

function showBanner(type, text) {
  if (!bannerEl) return;
  bannerEl.className = `banner ${type}`;
  bannerEl.textContent = text;
}

function hideBanner() {
  if (bannerEl) bannerEl.className = 'banner hidden';
}

function getWebDeviceId() {
  let id = localStorage.getItem('flolite_web_device_id');
  if (!id || id.length < 12) {
    const arr = new Uint8Array(8);
    crypto.getRandomValues(arr);
    id = 'WEB-' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    localStorage.setItem('flolite_web_device_id', id);
  }
  return id;
}

async function fetchJsonSafe(url, opts = {}) {
  const res = await fetch(url, opts);
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    return { ok: false, apiUnavailable: true, status: res.status, data: null };
  }
  const data = await res.json().catch(() => null);
  return { ok: res.ok, apiUnavailable: false, status: res.status, data };
}

function showQuotaNotice() {
  showBanner(
    'info',
    '⏳ Serviciul de conturi este temporar ocupat. Poți descărca aplicațiile TV și Mobil normal din secțiunea de descărcare.'
  );
}

function formatShortVersion(rawVer, fallback) {
  const m = String(rawVer || '').match(/(\d+\.\d+(?:\.\d+)?)/);
  return m ? `v${m[1]}` : fallback;
}

function renderDesktopQr(canvasEl, url) {
  if (!canvasEl || typeof window.renderFloQr !== 'function') return;
  if (window.innerWidth < 768) return;
  window.renderFloQr(canvasEl, url);
}

function renderAccountBox() {
  const acc = state.account;
  if (!state.token || !acc) {
    accSummaryEl.classList.add('hidden');
    if (navAccCodeEl) navAccCodeEl.textContent = '#FLO';
    return;
  }
  accSummaryEl.classList.remove('hidden');
  const codeText = `#${acc.account_code || '--'}`;
  accCodeEl.textContent = codeText;
  if (navAccCodeEl) navAccCodeEl.textContent = codeText;
  accIdentEl.textContent = acc.identifier || acc.account_code || 'Cont nou';
  accPlanEl.textContent = String(acc.plan || 'trial').toUpperCase();

  let statusLabel = 'EXPIRAT';
  let badgeCls = 'expired';
  let expiryTxt = 'Expirat';
  if (acc.status === 'trial_pending' || acc.trialPending || acc.trial_pending) {
    statusLabel = 'TRIAL PENDING';
    badgeCls = 'trial';
    expiryTxt = '0h pe web • Se activează pe Android TV / Mobile';
  } else if (acc.licensed) {
    if (acc.status === 'active') {
      statusLabel = 'ACTIV';
      badgeCls = 'active';
      expiryTxt = `${acc.days_left || 1} zile rămase`;
    } else {
      statusLabel = 'TRIAL';
      badgeCls = 'trial';
      expiryTxt = `${acc.hours_left || 0}h ${acc.mins_left || 0}m rămase`;
    }
  } else if (acc.trialAlreadyClaimed || acc.trial_already_claimed) {
    statusLabel = 'FĂRĂ TRIAL';
    badgeCls = 'expired';
    expiryTxt = 'Dispozitivul a folosit deja trial-ul';
  }
  accBadgeEl.textContent = statusLabel;
  accBadgeEl.className = `badge ${badgeCls}`;
  accExpiryEl.textContent = expiryTxt;

  const profBox = document.getElementById('acc-profile-box');
  if (profBox && acc.needs_credentials) {
    profBox.classList.remove('hidden');
  }

  if (acc.account_code) {
    state.pay.code = acc.account_code;
    const payInp = document.getElementById('portal-pay-code-inp');
    if (payInp && !payInp.value) payInp.value = acc.account_code;
  }
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  panelAuth.classList.toggle('hidden', tab !== 'login' && tab !== 'register');
  panelDevices.classList.toggle('hidden', tab !== 'devices');
  panelLinkTv.classList.toggle('hidden', tab !== 'linktv');
  panelParental.classList.toggle('hidden', tab !== 'parental');
  panelPay.classList.toggle('hidden', tab !== 'pay');

  if (loginLimitBox) loginLimitBox.classList.add('hidden');

  const lblIdent = document.getElementById('lbl-auth-ident');
  const lblPin = document.getElementById('lbl-auth-pin');
  if (tab === 'login') {
    if (lblIdent) lblIdent.textContent = 'Email, Utilizator sau ID #FLOxxxx';
    if (lblPin) lblPin.textContent = 'Parolă (min. 6 caractere) / PIN cont vechi';
    if (authPinInp) authPinInp.placeholder = 'Parola contului';
    btnAuthSubmit.textContent = '🔑 Intră în Cont';
  } else if (tab === 'register') {
    if (lblIdent) lblIdent.textContent = 'Email sau Username unic';
    if (lblPin) lblPin.textContent = 'Parolă (minim 6 caractere)';
    if (authPinInp) authPinInp.placeholder = 'Minim 6 caractere';
    btnAuthSubmit.textContent = '✨ Creează Cont';
  } else if (tab === 'devices') {
    loadDevicesList();
  } else if (tab === 'linktv') {
    renderDesktopQr(document.getElementById('linktv-qr-canvas'), `${location.origin}/link`);
  } else if (tab === 'parental') {
    loadParentalPrefs();
  } else if (tab === 'pay') {
    initPortalPay();
  }
}

function saveAccountSession(token, acc) {
  state.token = token;
  state.account = acc || null;
  localStorage.setItem('flolite_session_token', token);
  if (acc) {
    localStorage.setItem('flolite_account_code', acc.account_code || '');
    localStorage.setItem('flolite_account_ident', acc.identifier || acc.account_code || '');
    localStorage.setItem('flolite_account_plan', acc.plan || 'trial');
    localStorage.setItem('flolite_account_status', acc.status || 'trial');
  }
  renderAccountBox();
  notifyAuthChanged();
}

function clearAccountSession() {
  state.token = '';
  state.account = null;
  localStorage.removeItem('flolite_session_token');
  localStorage.removeItem('flolite_account_code');
  localStorage.removeItem('flolite_account_ident');
  localStorage.removeItem('flolite_account_plan');
  localStorage.removeItem('flolite_account_status');
  renderAccountBox();
  notifyAuthChanged();
}

async function refreshAccountStatus(quiet = false) {
  if (!state.token) {
    renderAccountBox();
    notifyAuthChanged();
    return;
  }
  try {
    const devId = getWebDeviceId();
    const res = await fetchJsonSafe(`/api/tv/status?st=${encodeURIComponent(state.token)}&device_id=${encodeURIComponent(devId)}`);
    if (res.apiUnavailable) {
      if (!quiet) showQuotaNotice();
      return;
    }
    if (res.ok && res.data && !res.data.requireAuth) {
      state.account = res.data;
      localStorage.setItem('flolite_account_code', res.data.account_code || '');
      localStorage.setItem('flolite_account_ident', res.data.identifier || res.data.account_code || '');
      localStorage.setItem('flolite_account_plan', res.data.plan || 'trial');
      localStorage.setItem('flolite_account_status', res.data.status || 'trial');
      renderAccountBox();
      notifyAuthChanged();
    } else if (res.status === 401 || res.status === 403 || (res.data && (res.data.revoked || res.data.requireAuth))) {
      clearAccountSession();
    }
  } catch {
    if (!quiet) showBanner('err', 'Eroare de rețea la verificarea contului.');
  }
}

function renderDeviceRows(containerEl, devs, tokenForRemoval, onRemoved) {
  containerEl.innerHTML = '';
  const myDevId = getWebDeviceId();
  if (!devs.length) {
    containerEl.innerHTML = '<div style="font-size:13px;color:var(--muted);">Niciun dispozitiv TV/Mobil conectat încă. Browserul web nu ocupă slot.</div>';
    return;
  }
  devs.forEach((d) => {
    const row = document.createElement('div');
    row.className = 'dev-row';
    const info = document.createElement('div');
    info.className = 'dev-info';
    const strong = document.createElement('strong');
    strong.textContent = d.device_label || d.device_id;
    const sub = document.createElement('div');
    sub.className = 'dev-sub';
    sub.textContent = `${String(d.client_type || 'device').toUpperCase()}${d.device_id === myDevId ? ' • Acest browser' : ''}`;
    info.appendChild(strong);
    info.appendChild(sub);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-danger';
    btn.textContent = 'Deconectează';
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const rm = await fetchJsonSafe('/api/auth/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenForRemoval}` },
        body: JSON.stringify({ action: 'remove', device_id: d.device_id }),
      });
      if (rm.apiUnavailable) {
        showQuotaNotice();
      } else if (rm.ok) {
        showBanner('ok', '✅ Dispozitiv deconectat din cont.');
        if (d.device_id === myDevId && tokenForRemoval === state.token) {
          clearAccountSession();
        }
        onRemoved(d.device_id);
      } else {
        showBanner('err', (rm.data && rm.data.error) || 'Eroare la deconectare.');
      }
      btn.disabled = false;
    });
    row.appendChild(info);
    row.appendChild(btn);
    containerEl.appendChild(row);
  });
}

async function loadDevicesList() {
  const counterEl = document.getElementById('devices-counter');
  const listEl = document.getElementById('devices-list');
  if (!listEl || !counterEl) return;
  if (!state.token) {
    counterEl.textContent = 'Autentifică-te mai întâi ca să vezi și să gestionezi dispozitivele.';
    listEl.innerHTML = '';
    return;
  }
  counterEl.textContent = 'Se încarcă dispozitivele...';
  listEl.innerHTML = '';
  try {
    const res = await fetchJsonSafe(`/api/auth/devices?st=${encodeURIComponent(state.token)}`);
    if (res.apiUnavailable) {
      showQuotaNotice();
      counterEl.textContent = 'Serviciu temporar indisponibil.';
      return;
    }
    if (!res.ok || !res.data) {
      counterEl.textContent = (res.data && res.data.error) || 'Nu s-au putut încărca dispozitivele.';
      return;
    }
    const devs = Array.isArray(res.data.devices) ? res.data.devices : [];
    counterEl.textContent = `Dispozitive active: ${devs.length} / ${res.data.max_devices || 5}`;
    renderDeviceRows(listEl, devs, state.token, () => loadDevicesList());
  } catch {
    counterEl.textContent = 'Eroare de conexiune.';
  }
}

async function loadParentalPrefs() {
  if (!state.token) return;
  try {
    const res = await fetchJsonSafe(`/api/sync?st=${encodeURIComponent(state.token)}`);
    if (res.ok && res.data && res.data.prefs) {
      const p = res.data.prefs;
      const chk = document.getElementById('parental-unlocked-chk');
      const inp = document.getElementById('parental-pin-input');
      if (chk) chk.checked = Boolean(p.adult_unlocked);
      if (inp && p.parental_pin) inp.value = String(p.parental_pin);
    }
  } catch {}
}

async function loadAppVersions() {
  try {
    const res = await fetchJsonSafe('/api/version.json?t=' + Date.now());
    if (!res.ok || !res.data) return;
    const tv = res.data.tv || {};
    const mob = res.data.mobile || {};
    const vTv = document.getElementById('ver-tv');
    const vMob = document.getElementById('ver-mobile');
    if (vTv && tv.versionName) vTv.textContent = formatShortVersion(tv.versionName, 'v5.4');
    if (vMob && mob.versionName) vMob.textContent = formatShortVersion(mob.versionName, 'v5.5');
  } catch {}
}

/* Integrated Portal Payment Logic */
function getEffectivePayPricing() {
  const cfg = state.pay.promo === 'FONDATOR'
    ? PLAN_CONFIG.founding
    : (state.pay.plan === 'solo' ? PLAN_CONFIG.solo : PLAN_CONFIG.family);
  const dur = cfg.durations.find((d) => d.key === state.pay.duration) || cfg.durations[0];
  state.pay.duration = dur.key;
  return {
    key: cfg.key,
    name: cfg.name,
    devices: cfg.devices,
    durationKey: dur.key,
    durationLabel: dur.label,
    days: dur.days,
    ron: dur.ron,
    eur: dur.eur,
    durations: cfg.durations,
  };
}

function renderPortalPayPricing() {
  const pSolo = document.getElementById('p-plan-solo');
  const pFamily = document.getElementById('p-plan-family');
  const durGrid = document.getElementById('portal-durations-grid');
  const foundingBanner = document.getElementById('portal-founding-banner');
  const totalLbl = document.getElementById('portal-selected-total');
  const revAmtLbl = document.getElementById('portal-rev-amt');
  const ppApiAmtLbl = document.getElementById('portal-pp-api-amt');
  const revBtn = document.getElementById('btn-portal-revolut');
  const revQr = document.getElementById('portal-revolut-qr');
  const ppMeBtn = document.getElementById('btn-portal-paypal-me');

  if (pSolo) pSolo.classList.toggle('selected', state.pay.plan === 'solo' && state.pay.promo !== 'FONDATOR');
  if (pFamily) pFamily.classList.toggle('selected', state.pay.plan === 'family' || state.pay.promo === 'FONDATOR');
  if (foundingBanner) foundingBanner.classList.toggle('hidden', state.pay.promo !== 'FONDATOR');

  const p = getEffectivePayPricing();
  if (durGrid) {
    durGrid.innerHTML = '';
    p.durations.forEach((d) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dur-btn${d.key === p.durationKey ? ' selected' : ''}`;
      const top = document.createElement('div');
      top.className = 'dur-top';
      const lSpan = document.createElement('span');
      lSpan.textContent = d.label;
      const rSpan = document.createElement('span');
      rSpan.className = 'dur-price';
      rSpan.textContent = `${d.ron} lei`;
      top.append(lSpan, rSpan);

      const note = document.createElement('div');
      note.className = 'dur-note';
      note.textContent = d.note || `${p.devices} dispozitiv${p.devices > 1 ? 'e' : ''}`;
      btn.append(top, note);

      btn.addEventListener('click', () => {
        state.pay.duration = d.key;
        renderPortalPayPricing();
      });
      durGrid.appendChild(btn);
    });
  }

  if (totalLbl) totalLbl.textContent = `${p.ron} lei • ${p.name} ${p.durationLabel}`;
  if (revAmtLbl) revAmtLbl.textContent = `${p.ron} lei`;
  if (ppApiAmtLbl) ppApiAmtLbl.textContent = `${p.ron} lei`;

  const acc = state.pay.loadedAccount;
  if (acc) {
    const ppHandle = (acc.paypal_me_handle || 'gagiomen').replace(/^@/, '').trim();
    const revHandle = (acc.revolut_handle || 'floringagiu').replace(/^@/, '').trim();
    const cur = (acc.paypal_currency || 'EUR').toUpperCase();
    const revUrl = `https://revolut.me/${encodeURIComponent(revHandle)}`;
    if (revBtn) revBtn.href = revUrl;
    renderDesktopQr(revQr, revUrl);

    const ppAmount = cur === 'RON' ? String(p.ron) : p.eur;
    if (ppMeBtn) {
      ppMeBtn.href = `https://www.paypal.me/${encodeURIComponent(ppHandle)}/${encodeURIComponent(ppAmount)}${cur}`;
      ppMeBtn.textContent = `💙 Plătește ${p.ron} lei (${ppAmount} ${cur}) prin PayPal.me`;
    }
  }
}

async function lookupPortalPayAccount(codeRaw) {
  const code = String(codeRaw || '').trim();
  const checkoutEl = document.getElementById('portal-pay-checkout');
  const statusEl = document.getElementById('portal-pay-account-status');
  const copyLbl = document.getElementById('portal-copy-code-lbl');
  const qrHint = document.getElementById('portal-qr-hint');
  const ppApiBtn = document.getElementById('btn-portal-paypal-api');
  const ppMeBtn = document.getElementById('btn-portal-paypal-me');

  if (!code) {
    if (checkoutEl) checkoutEl.classList.add('hidden');
    return;
  }

  const res = await fetchJsonSafe(
    `/api/pay/lookup?code=${encodeURIComponent(code)}&plan=${encodeURIComponent(state.pay.plan)}&promo=${encodeURIComponent(state.pay.promo)}&duration=${encodeURIComponent(state.pay.duration)}`
  );
  if (res.apiUnavailable) {
    showQuotaNotice();
    return;
  }
  if (!res.ok || !res.data) {
    showBanner('err', (res.data && res.data.error) || 'Cont negăsit. Verifică codul #FLOxxxx sau emailul.');
    if (checkoutEl) checkoutEl.classList.add('hidden');
    return;
  }

  const data = res.data;
  state.pay.loadedAccount = data;
  state.pay.code = data.account_code;

  if (checkoutEl) checkoutEl.classList.remove('hidden');
  if (copyLbl) copyLbl.textContent = `ID: #${data.account_code}`;
  if (qrHint) qrHint.textContent = `#${data.account_code}`;

  if (statusEl) {
    if (data.status === 'trial_pending') {
      statusEl.textContent = `Cont #${data.account_code} • Trial 48h pregătit.`;
    } else if (data.licensed) {
      statusEl.textContent = data.status === 'trial'
        ? `Cont #${data.account_code} • Trial activ (${data.hours_left}h ${data.mins_left}m rămase).`
        : `Cont #${data.account_code} • Abonament ${String(data.plan || '').toUpperCase()} (${data.days_left} zile rămase).`;
    } else {
      statusEl.textContent = `Cont #${data.account_code} • Abonament expirat — alege pachetul dorit.`;
    }
  }

  if (ppApiBtn && ppMeBtn) {
    if (data.paypal_enabled) {
      ppApiBtn.classList.remove('hidden');
      ppMeBtn.classList.add('hidden');
    } else {
      ppApiBtn.classList.add('hidden');
      ppMeBtn.classList.remove('hidden');
    }
  }

  if (data.pending_payment) {
    showBanner('info', `⏳ Există o plată în curs de verificare (${data.pending_payment.amount_charged}). Administratorul a fost notificat.`);
  }
  renderPortalPayPricing();
}

function initPortalPay() {
  const codeInp = document.getElementById('portal-pay-code-inp');
  const candidate = (state.account && state.account.account_code) || state.pay.code || localStorage.getItem('flolite_account_code') || '';
  if (codeInp && candidate && !codeInp.value) {
    codeInp.value = candidate;
  }
  if (candidate) {
    lookupPortalPayAccount(candidate);
  } else {
    renderPortalPayPricing();
  }
}

/* Event Bindings */
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

const mobileMenuBtn = document.getElementById('mobile-menu-btn');
const mobileNavDrawer = document.getElementById('mobile-nav-drawer');
mobileMenuBtn?.addEventListener('click', () => {
  const isOpen = mobileNavDrawer.classList.toggle('open');
  mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
});
document.querySelectorAll('.mobile-nav-item').forEach((item) => {
  item.addEventListener('click', () => {
    mobileNavDrawer?.classList.remove('open');
    mobileMenuBtn?.setAttribute('aria-expanded', 'false');
  });
});

document.querySelectorAll('.pricing-pick-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const action = btn.dataset.action;
    const portalEl = document.getElementById('portal');
    if (action === 'trial') {
      switchTab('register');
    } else if (action === 'plan') {
      state.pay.plan = btn.dataset.plan === 'solo' ? 'solo' : 'family';
      if (state.pay.plan === 'solo' && state.pay.promo === 'FONDATOR') {
        state.pay.promo = '';
      }
      switchTab('pay');
    }
    portalEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

btnAuthSubmit?.addEventListener('click', async () => {
  const identifier = (authIdentInp.value || '').trim();
  const password = (authPinInp.value || '').trim();
  const isRegister = state.tab === 'register';
  const looksLikeFloCode = /^#?flo\d+/i.test(identifier) || /^fl-[a-z0-9]+/i.test(identifier);

  if (!identifier) {
    showBanner('err', 'Introdu un email/username valid.');
    return;
  }
  if (isRegister && password.length < 6) {
    showBanner('err', 'Parola trebuie să conțină minim 6 caractere.');
    return;
  }
  if (!isRegister && !looksLikeFloCode && password.length < 4) {
    showBanner('err', 'Introdu parola (min. 6 caractere) sau ID-ul #FLOxxxx.');
    return;
  }
  btnAuthSubmit.disabled = true;
  hideBanner();
  loginLimitBox?.classList.add('hidden');
  try {
    const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
    const res = await fetchJsonSafe(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier,
        password,
        device_id: getWebDeviceId(),
        device_label: navigator.platform || 'Web Portal',
        client_type: 'web',
      }),
    });
    if (res.apiUnavailable) {
      showQuotaNotice();
    } else if (res.ok && res.data && res.data.session_token) {
      saveAccountSession(res.data.session_token, res.data.account);
      const floId = res.data.flo_id || (res.data.account && res.data.account.account_code) || '';
      if (isRegister) {
        const msg = res.data.trialAlreadyClaimed
          ? `Cont creat (#${floId})! Acesta nu mai beneficiază de trial gratuit; alege pachetul Solo sau Family.`
          : `✅ Cont creat cu succes! ID-ul tău unic de suport și plată este #${floId}. Trial-ul de 48h se activează la prima conectare în aplicația Android TV / Mobile.`;
        showBanner(res.data.trialAlreadyClaimed ? 'info' : 'ok', msg);
      } else if (res.data.trialAlreadyClaimed) {
        showBanner('info', res.data.message || 'Dispozitivul a beneficiat deja de perioada de testare gratuită.');
      } else {
        showBanner('ok', res.data.message || '✅ Autentificat cu succes!');
      }
    } else if (res.status === 409 && res.data && res.data.error === 'DEVICE_LIMIT_REACHED') {
      showBanner('err', res.data.message || 'Limita de dispozitive a fost atinsă.');
      if (loginLimitBox && loginLimitList && res.data.manage_token) {
        loginLimitBox.classList.remove('hidden');
        renderDeviceRows(loginLimitList, res.data.devices || [], res.data.manage_token, () => {
          loginLimitBox.classList.add('hidden');
          btnAuthSubmit.click();
        });
      }
    } else {
      showBanner('err', (res.data && (res.data.message || res.data.error)) || 'Eroare la autentificare.');
    }
  } catch {
    showBanner('err', 'Eroare de conexiune.');
  }
  btnAuthSubmit.disabled = false;
});

document.getElementById('btn-acc-profile-toggle')?.addEventListener('click', () => {
  const profBox = document.getElementById('acc-profile-box');
  if (profBox) profBox.classList.toggle('hidden');
});

document.getElementById('btn-prof-save')?.addEventListener('click', async () => {
  if (!state.token) return;
  const identInp = document.getElementById('prof-ident');
  const passInp = document.getElementById('prof-pass');
  const identifier = (identInp?.value || '').trim();
  const password = (passInp?.value || '').trim();
  if (!identifier || password.length < 6) {
    showBanner('err', 'Introdu un email/username valid și o parolă de minim 6 caractere.');
    return;
  }
  try {
    const res = await fetchJsonSafe('/api/auth/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
      body: JSON.stringify({ identifier, password }),
    });
    if (res.ok && res.data && res.data.account) {
      saveAccountSession(state.token, res.data.account);
      document.getElementById('acc-profile-box')?.classList.add('hidden');
      if (passInp) passInp.value = '';
      showBanner('ok', '✅ Email și parolă salvate cu succes!');
    } else {
      showBanner('err', (res.data && res.data.error) || 'Nu s-au putut salva datele.');
    }
  } catch {
    showBanner('err', 'Eroare de conexiune.');
  }
});

document.getElementById('btn-acc-pay')?.addEventListener('click', () => {
  switchTab('pay');
  document.getElementById('portal')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
document.getElementById('btn-acc-refresh')?.addEventListener('click', () => refreshAccountStatus(false));
document.getElementById('btn-acc-logout')?.addEventListener('click', () => {
  clearAccountSession();
  showBanner('info', 'Te-ai deconectat din portal.');
});

document.getElementById('btn-linktv-submit')?.addEventListener('click', async () => {
  const codeInp = document.getElementById('linktv-code');
  const code = ((codeInp && codeInp.value) || '').trim().toUpperCase();
  if (!state.token) {
    showBanner('err', 'Autentifică-te sau creează un cont înainte de a conecta televizorul.');
    switchTab('login');
    return;
  }
  if (!code) {
    showBanner('err', 'Introdu codul afișat pe televizor (ex: FLO-842).');
    return;
  }
  const btn = document.getElementById('btn-linktv-submit');
  btn.disabled = true;
  try {
    const res = await fetchJsonSafe('/api/auth/link-tv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
      body: JSON.stringify({ action: 'confirm', code }),
    });
    if (res.apiUnavailable) showQuotaNotice();
    else if (res.ok && res.data && res.data.ok) {
      showBanner('ok', `✅ Televizorul (${res.data.device_label || 'Android TV'}) s-a conectat la contul ${res.data.identifier}!`);
      if (codeInp) codeInp.value = '';
    } else {
      showBanner('err', (res.data && res.data.error) || 'Cod TV invalid sau expirat.');
    }
  } catch {
    showBanner('err', 'Eroare de conexiune.');
  }
  btn.disabled = false;
});

document.getElementById('btn-parental-save')?.addEventListener('click', async () => {
  if (!state.token) {
    showBanner('err', 'Autentifică-te mai întâi ca să salvezi setările parentale în cloud.');
    switchTab('login');
    return;
  }
  const pin = (document.getElementById('parental-pin-input')?.value || '').trim();
  const unlocked = Boolean(document.getElementById('parental-unlocked-chk')?.checked);
  if (!/^\d{4}$/.test(pin)) {
    showBanner('err', 'PIN-ul parental trebuie să conțină exact 4 cifre.');
    return;
  }
  try {
    const res = await fetchJsonSafe('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
      body: JSON.stringify({ prefs: { parental_pin: pin, adult_unlocked: unlocked } }),
    });
    if (res.apiUnavailable) showQuotaNotice();
    else if (res.ok) showBanner('ok', '✅ PIN-ul Parental & preferințele 18+ au fost salvate în Cloud.');
    else showBanner('err', (res.data && res.data.error) || 'Eroare la salvare.');
  } catch {
    showBanner('err', 'Eroare de conexiune.');
  }
});

document.getElementById('btn-voucher-redeem')?.addEventListener('click', async () => {
  const codeInp = document.getElementById('voucher-input');
  const code = (codeInp?.value || '').trim().toUpperCase();
  if (!code) return;
  if (!state.token && !state.pay.code) {
    showBanner('err', 'Autentifică-te sau creează un cont ca să aplici voucherul.');
    return;
  }
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const res = await fetchJsonSafe('/api/tv/redeem', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        code,
        account_code: state.pay.code || undefined,
        device_id: getWebDeviceId(),
      }),
    });
    if (res.apiUnavailable) showQuotaNotice();
    else if (res.ok && res.data && res.data.ok) {
      showBanner('ok', `✅ Voucher activat! +${res.data.days_added || 30} zile adăugate pe contul #${res.data.account_code}.`);
      if (codeInp) codeInp.value = '';
      refreshAccountStatus(true);
      if (state.tab === 'pay' && state.pay.code) lookupPortalPayAccount(state.pay.code);
    } else {
      showBanner('err', (res.data && res.data.error) || 'Voucher invalid sau deja folosit.');
    }
  } catch {
    showBanner('err', 'Eroare de conexiune.');
  }
});

/* Integrated Payment Events */
document.getElementById('btn-portal-pay-find')?.addEventListener('click', () => {
  const val = document.getElementById('portal-pay-code-inp')?.value || '';
  lookupPortalPayAccount(val);
});
document.getElementById('portal-pay-code-inp')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    lookupPortalPayAccount(e.target.value);
  }
});

document.getElementById('p-plan-solo')?.addEventListener('click', () => {
  state.pay.plan = 'solo';
  if (state.pay.promo === 'FONDATOR') state.pay.promo = '';
  renderPortalPayPricing();
});
document.getElementById('p-plan-family')?.addEventListener('click', () => {
  state.pay.plan = 'family';
  renderPortalPayPricing();
});

document.getElementById('btn-portal-apply-promo')?.addEventListener('click', () => {
  const code = (document.getElementById('portal-promo-input')?.value || '').trim().toUpperCase();
  if (code === 'FONDATOR') {
    state.pay.promo = 'FONDATOR';
    state.pay.plan = 'family';
    renderPortalPayPricing();
    showBanner('ok', '🌟 Cod promo FONDATOR aplicat: tarif 19 lei / lună (Family 5 dispozitive + Cloud Sync).');
  } else {
    state.pay.promo = '';
    renderPortalPayPricing();
    showBanner('err', 'Cod promo invalid. Poți folosi codul FONDATOR dacă ai primit invitație.');
  }
});

document.getElementById('btn-portal-copy-id')?.addEventListener('click', async () => {
  if (!state.pay.code) return;
  const txt = `#${state.pay.code}`;
  const btn = document.getElementById('btn-portal-copy-id');
  try {
    await navigator.clipboard.writeText(txt);
    if (btn) {
      btn.textContent = '✅ Copiat!';
      setTimeout(() => { btn.textContent = '📋 Copiază ID'; }, 2000);
    }
    showBanner('info', `ID-ul ${txt} a fost copiat! Adaugă-l la descrierea transferului.`);
  } catch {
    showBanner('info', `Copiază manual ID-ul: ${txt}`);
  }
});

document.getElementById('btn-portal-notify-paid')?.addEventListener('click', async () => {
  if (!state.pay.code) return;
  const btn = document.getElementById('btn-portal-notify-paid');
  btn.disabled = true;
  const pricing = getEffectivePayPricing();
  try {
    const res = await fetchJsonSafe('/api/pay/revolut-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_code: state.pay.code,
        plan: pricing.key,
        duration: pricing.durationKey,
        promo_code: state.pay.promo,
        provider: 'transfer',
        sender_name: (document.getElementById('portal-notify-sender')?.value || '').trim(),
      }),
    });
    if (res.apiUnavailable) showQuotaNotice();
    else if (res.ok && res.data && res.data.ok) {
      showBanner(
        'ok',
        `✅ Notificare trimisă pentru #${res.data.account_code} (${pricing.name} • ${pricing.durationLabel} - ${pricing.ron} lei)! Contul va fi activat în cel mai scurt timp.`
      );
    } else {
      showBanner('err', (res.data && res.data.error) || 'Nu s-a putut trimite notificarea.');
    }
  } catch {
    showBanner('err', 'Eroare de rețea.');
  }
  btn.disabled = false;
});

document.getElementById('btn-portal-paypal-api')?.addEventListener('click', async () => {
  if (!state.pay.code) return;
  const btn = document.getElementById('btn-portal-paypal-api');
  btn.disabled = true;
  const pricing = getEffectivePayPricing();
  try {
    const res = await fetchJsonSafe('/api/pay/paypal-create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_code: state.pay.code,
        plan: pricing.key,
        duration: pricing.durationKey,
        promo_code: state.pay.promo,
      }),
    });
    if (res.ok && res.data && res.data.approve_url) {
      location.href = res.data.approve_url;
      return;
    }
    showBanner('err', (res.data && res.data.error) || 'Eroare PayPal.');
  } catch {
    showBanner('err', 'Eroare de rețea PayPal.');
  }
  btn.disabled = false;
});

loadAppVersions();
if (state.token) {
  refreshAccountStatus(true);
}
