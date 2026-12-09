const qs = new URLSearchParams(location.search);
let authMode = 'login';

const banner = document.getElementById('link-banner');
const authBox = document.getElementById('auth-box');
const linkBox = document.getElementById('link-box');
const tvCodeInput = document.getElementById('tv-code-input');
const loggedInfo = document.getElementById('logged-user-info');
const tabLogin = document.getElementById('tab-login');
const tabReg = document.getElementById('tab-reg');
const authIdent = document.getElementById('auth-ident');
const authPin = document.getElementById('auth-pin');
const btnAuth = document.getElementById('btn-auth-submit');
const btnLink = document.getElementById('btn-link-submit');
const btnSwitch = document.getElementById('btn-switch-acc');

function showBanner(type, msg) {
  banner.className = `banner ${type}`;
  banner.textContent = msg;
}

function getDeviceId() {
  let id = localStorage.getItem('flolite_web_device_id');
  if (!id || id.length < 12) {
    const arr = new Uint8Array(8);
    crypto.getRandomValues(arr);
    id = 'WEB-' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    localStorage.setItem('flolite_web_device_id', id);
  }
  return id;
}

function syncUI() {
  const token = localStorage.getItem('flolite_session_token') || '';
  const ident = localStorage.getItem('flolite_account_ident') || localStorage.getItem('flolite_account_code') || '';
  if (token) {
    authBox.classList.add('hidden');
    linkBox.classList.remove('hidden');
    loggedInfo.textContent = `Conectat ca: ${ident || 'Cont Flo Lite'}`;
  } else {
    authBox.classList.remove('hidden');
    linkBox.classList.add('hidden');
  }
}

tabLogin.onclick = () => {
  authMode = 'login';
  tabLogin.classList.add('active');
  tabReg.classList.remove('active');
  const lbl = document.getElementById('lbl-auth-pin');
  if (lbl) lbl.textContent = 'Parolă (min. 6 caractere) / PIN cont vechi';
  btnAuth.textContent = 'Autentificare & Continuare';
};
tabReg.onclick = () => {
  authMode = 'register';
  tabReg.classList.add('active');
  tabLogin.classList.remove('active');
  const lbl = document.getElementById('lbl-auth-pin');
  if (lbl) lbl.textContent = 'Parolă (minim 6 caractere)';
  btnAuth.textContent = 'Creează Cont & Continuă';
};

btnSwitch.onclick = () => {
  localStorage.removeItem('flolite_session_token');
  syncUI();
};

btnAuth.onclick = async () => {
  const identifier = (authIdent.value || '').trim();
  const password = (authPin.value || '').trim();
  if (!identifier) {
    showBanner('err', 'Introdu emailul/utilizatorul sau #FLOxxxx.');
    return;
  }
  if (authMode === 'register' && password.length < 6) {
    showBanner('err', 'Parola trebuie să conțină minim 6 caractere.');
    return;
  }
  btnAuth.disabled = true;
  try {
    const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier,
        password,
        device_id: getDeviceId(),
        device_label: navigator.platform || 'Web Browser',
        client_type: 'web',
      }),
    });
    const data = await res.json();
    if (res.ok && data.session_token) {
      localStorage.setItem('flolite_session_token', data.session_token);
      localStorage.setItem('flolite_account_code', data.account.account_code);
      localStorage.setItem('flolite_account_ident', data.account.identifier || data.account.account_code);
      const floId = data.flo_id || data.account.account_code || '';
      showBanner(
        'ok',
        authMode === 'register'
          ? `✅ Cont creat cu succes! ID-ul tău unic de suport și plată este #${floId}. Acum apasă pe Conectează Televizorul.`
          : '✅ Autentificat! Acum apasă pe Conectează Televizorul.'
      );
      syncUI();
    } else {
      showBanner('err', data.message || data.error || 'Eroare autentificare.');
    }
  } catch {
    showBanner('err', 'Eroare de rețea.');
  }
  btnAuth.disabled = false;
};

btnLink.onclick = async () => {
  const code = (tvCodeInput.value || '').trim().toUpperCase();
  const token = localStorage.getItem('flolite_session_token') || '';
  if (!code) return;
  btnLink.disabled = true;
  try {
    const res = await fetch('/api/auth/link-tv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'confirm', code }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      showBanner('ok', `✅ Televizorul (${data.device_label || 'Android TV'}) s-a conectat la contul ${data.identifier}! Ecranul TV se deblochează în 3 secunde.`);
    } else {
      showBanner('err', data.error || 'Cod TV invalid sau expirat.');
    }
  } catch {
    showBanner('err', 'Eroare de conexiune.');
  }
  btnLink.disabled = false;
};

if (qs.get('code')) {
  tvCodeInput.value = qs.get('code').trim().toUpperCase();
}
syncUI();
