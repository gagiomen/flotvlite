const state = {
  tab: 'login',
  token: localStorage.getItem('flolite_session_token') || '',
  account: null,
};

const bannerEl = document.getElementById('portal-banner');
const accSummaryEl = document.getElementById('account-summary');
const accCodeEl = document.getElementById('acc-code');
const accBadgeEl = document.getElementById('acc-badge');
const accIdentEl = document.getElementById('acc-ident');
const accPlanEl = document.getElementById('acc-plan');
const accExpiryEl = document.getElementById('acc-expiry');
const btnAccPay = document.getElementById('btn-acc-pay');

const panelAuth = document.getElementById('panel-auth');
const panelDevices = document.getElementById('panel-devices');
const panelLinkTv = document.getElementById('panel-linktv');
const panelParental = document.getElementById('panel-parental');

const authIdentInp = document.getElementById('auth-ident');
const authPinInp = document.getElementById('auth-pin');
const btnAuthSubmit = document.getElementById('btn-auth-submit');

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
    '⏳ API-ul de conturi este temporar limitat pe Cloudflare (se restabilește automat la resetarea cotei zilnice sau după upgrade). Poți descărca aplicațiile TV & Mobil normal din dreapta.'
  );
}

function renderAccountBox() {
  const acc = state.account;
  if (!state.token || !acc) {
    accSummaryEl.classList.add('hidden');
    return;
  }
  accSummaryEl.classList.remove('hidden');
  accCodeEl.textContent = `#${acc.account_code || '--'}`;
  accIdentEl.textContent = acc.identifier || acc.account_code || 'Cont guest';
  accPlanEl.textContent = String(acc.plan || 'trial').toUpperCase();

  let statusLabel = 'EXPIRAT';
  let badgeCls = 'expired';
  let expiryTxt = 'Expirat';
  if (acc.licensed) {
    if (acc.status === 'active') {
      statusLabel = 'ACTIV';
      badgeCls = 'active';
      expiryTxt = `${acc.days_left || 1} zile rămase`;
    } else if (acc.status === 'trial_pending') {
      statusLabel = 'TRIAL 48H';
      badgeCls = 'trial';
      expiryTxt = 'Pornește la primul Play în aplicație';
    } else {
      statusLabel = 'TRIAL';
      badgeCls = 'trial';
      expiryTxt = `${acc.hours_left || 0}h ${acc.mins_left || 0}m rămase`;
    }
  }
  accBadgeEl.textContent = statusLabel;
  accBadgeEl.className = `badge ${badgeCls}`;
  accExpiryEl.textContent = expiryTxt;
  if (btnAccPay && acc.account_code) {
    btnAccPay.href = `/pay?code=${encodeURIComponent(acc.account_code)}`;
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

  if (tab === 'login') {
    btnAuthSubmit.textContent = '🔑 Intră în Cont';
  } else if (tab === 'register') {
    btnAuthSubmit.textContent = '✨ Creează Cont & Primește Trial 48h';
  } else if (tab === 'devices') {
    loadDevicesList();
  } else if (tab === 'parental') {
    loadParentalPrefs();
  }
}

async function refreshAccountStatus(quiet = false) {
  if (!state.token) {
    renderAccountBox();
    return;
  }
  try {
    const devId = getWebDeviceId();
    const res = await fetchJsonSafe(`/api/tv/status?st=${encodeURIComponent(state.token)}&device_id=${encodeURIComponent(devId)}`);
    if (res.apiUnavailable) {
      if (!quiet) showQuotaNotice();
      return;
    }
    if (res.ok && res.data) {
      state.account = res.data;
      localStorage.setItem('flolite_account_code', res.data.account_code || '');
      localStorage.setItem('flolite_account_ident', res.data.identifier || res.data.account_code || '');
      renderAccountBox();
    } else if (res.status === 401 || res.status === 403 || (res.data && res.data.revoked)) {
      state.token = '';
      state.account = null;
      localStorage.removeItem('flolite_session_token');
      renderAccountBox();
    }
  } catch {
    if (!quiet) showBanner('err', 'Eroare de rețea la verificarea contului.');
  }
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
    listEl.innerHTML = '';
    const myDevId = getWebDeviceId();
    if (!devs.length) {
      listEl.innerHTML = '<div style="font-size:13px;color:var(--muted);">Niciun dispozitiv conectat încă.</div>';
      return;
    }
    devs.forEach((d) => {
      const row = document.createElement('div');
      row.className = 'dev-row';
      const info = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = d.device_label || d.device_id;
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:11px;color:var(--muted);';
      sub.textContent = `${String(d.client_type || 'device').toUpperCase()}${d.device_id === myDevId ? ' • Acest browser' : ''}`;
      info.appendChild(strong);
      info.appendChild(sub);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-danger';
      btn.textContent = 'Deconectează';
      btn.onclick = async () => {
        btn.disabled = true;
        const rm = await fetchJsonSafe('/api/auth/devices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
          body: JSON.stringify({ action: 'remove', device_id: d.device_id }),
        });
        if (rm.apiUnavailable) {
          showQuotaNotice();
        } else if (rm.ok) {
          showBanner('ok', '✅ Dispozitiv deconectat din cont.');
          if (d.device_id === myDevId) {
            state.token = '';
            state.account = null;
            localStorage.removeItem('flolite_session_token');
            renderAccountBox();
          }
          loadDevicesList();
        } else {
          showBanner('err', (rm.data && rm.data.error) || 'Eroare la deconectare.');
        }
        btn.disabled = false;
      };
      row.appendChild(info);
      row.appendChild(btn);
      listEl.appendChild(row);
    });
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
    const cTv = document.getElementById('chg-tv');
    const vMob = document.getElementById('ver-mobile');
    const cMob = document.getElementById('chg-mobile');
    if (vTv && tv.versionName) vTv.textContent = `v${tv.versionName}`;
    if (cTv && tv.changelog) cTv.textContent = tv.changelog;
    if (vMob && mob.versionName) vMob.textContent = `v${mob.versionName}`;
    if (cMob && mob.changelog) cMob.textContent = mob.changelog;
  } catch {}
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

btnAuthSubmit.addEventListener('click', async () => {
  const identifier = (authIdentInp.value || '').trim();
  const pin = (authPinInp.value || '').trim();
  if (!identifier || !/^\d{4,6}$/.test(pin)) {
    showBanner('err', 'Introdu email/utilizator și un PIN din 4–6 cifre.');
    return;
  }
  btnAuthSubmit.disabled = true;
  hideBanner();
  try {
    const endpoint = state.tab === 'register' ? '/api/auth/register' : '/api/auth/login';
    const res = await fetchJsonSafe(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier,
        pin,
        device_id: getWebDeviceId(),
        device_label: navigator.platform || 'Web Portal',
        client_type: 'web',
      }),
    });
    if (res.apiUnavailable) {
      showQuotaNotice();
    } else if (res.ok && res.data && res.data.session_token) {
      state.token = res.data.session_token;
      state.account = res.data.account || null;
      localStorage.setItem('flolite_session_token', state.token);
      if (state.account) {
        localStorage.setItem('flolite_account_code', state.account.account_code || '');
        localStorage.setItem('flolite_account_ident', state.account.identifier || state.account.account_code || '');
      }
      showBanner('ok', state.tab === 'register' ? '✅ Cont creat cu succes! Acum te poți autentifica pe TV și Telefon.' : '✅ Autentificat cu succes!');
      renderAccountBox();
    } else {
      showBanner('err', (res.data && (res.data.message || res.data.error)) || 'Eroare la autentificare.');
    }
  } catch {
    showBanner('err', 'Eroare de conexiune.');
  }
  btnAuthSubmit.disabled = false;
});

document.getElementById('btn-acc-refresh')?.addEventListener('click', () => refreshAccountStatus(false));
document.getElementById('btn-acc-logout')?.addEventListener('click', () => {
  state.token = '';
  state.account = null;
  localStorage.removeItem('flolite_session_token');
  renderAccountBox();
  showBanner('info', 'Te-ai deconectat din portal.');
});

document.getElementById('btn-linktv-submit')?.addEventListener('click', async () => {
  const codeInp = document.getElementById('linktv-code');
  const code = (codeInp && codeInp.value || '').trim().toUpperCase();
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
  const code = (document.getElementById('voucher-input')?.value || '').trim().toUpperCase();
  if (!code) return;
  if (!state.token) {
    showBanner('err', 'Autentifică-te sau creează un cont ca să aplici voucherul.');
    return;
  }
  try {
    const res = await fetchJsonSafe('/api/tv/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
      body: JSON.stringify({ code, device_id: getWebDeviceId() }),
    });
    if (res.apiUnavailable) showQuotaNotice();
    else if (res.ok && res.data && res.data.ok) {
      showBanner('ok', `✅ Voucher activat! +${res.data.days_added || 30} zile adăugate pe contul #${res.data.account_code}.`);
      refreshAccountStatus(true);
    } else {
      showBanner('err', (res.data && res.data.error) || 'Voucher invalid sau deja folosit.');
    }
  } catch {
    showBanner('err', 'Eroare de conexiune.');
  }
});

loadAppVersions();
if (state.token) {
  refreshAccountStatus(true);
}
