const params = new URLSearchParams(location.search);
let currentCode = (params.get('code') || localStorage.getItem('flolite_account_code') || '').trim();
let selectedPlan = (params.get('plan') || 'family').toLowerCase() === 'solo' ? 'solo' : 'family';
let selectedDuration = (params.get('duration') || '1m').toLowerCase();
let appliedPromo = (params.get('promo') || '').trim().toUpperCase();
let loadedAccount = null;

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

const el = {
  banner: document.getElementById('status-banner'),
  finderCard: document.getElementById('finder-card'),
  manualInput: document.getElementById('manual-tv-code'),
  btnFindTv: document.getElementById('btn-find-tv'),
  deviceCard: document.getElementById('device-card'),
  paymentCard: document.getElementById('payment-card'),
  voucherCard: document.getElementById('voucher-card'),
  codeDisplay: document.getElementById('tv-code-display'),
  identDisplay: document.getElementById('account-ident-display'),
  pill: document.getElementById('license-pill'),
  meta: document.getElementById('license-meta'),
  planSolo: document.getElementById('plan-solo'),
  planFamily: document.getElementById('plan-family'),
  durationsGrid: document.getElementById('durations-grid'),
  foundingBanner: document.getElementById('founding-active-banner'),
  promoInput: document.getElementById('promo-input'),
  btnApplyPromo: document.getElementById('btn-apply-promo'),
  copyAccountLabel: document.getElementById('copy-account-label'),
  btnCopyId: document.getElementById('btn-copy-id'),
  selectedTotalLabel: document.getElementById('selected-total-label'),
  revAmountLbl: document.getElementById('rev-amount-lbl'),
  btnRevolutLink: document.getElementById('btn-revolut-link'),
  revQrCanvas: document.getElementById('revolut-qr-canvas'),
  qrIdHint: document.getElementById('qr-id-hint'),
  btnPaypal: document.getElementById('btn-paypal'),
  paypalApiLabel: document.getElementById('paypal-api-label'),
  btnPaypalMeLink: document.getElementById('btn-paypal-me-link'),
  paypalMeLabel: document.getElementById('paypal-me-label'),
  notifySender: document.getElementById('notify-sender'),
  btnNotifyPaid: document.getElementById('btn-notify-paid'),
  voucherInput: document.getElementById('voucher-input'),
  btnRedeem: document.getElementById('btn-redeem'),
};

function showBanner(type, msg) {
  el.banner.className = `banner ${type}`;
  el.banner.textContent = msg;
}

function fmtDate(ms) {
  if (!ms) return '-';
  return new Date(ms).toLocaleString('ro-RO', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

function getEffectivePricing() {
  const cfg = appliedPromo === 'FONDATOR'
    ? PLAN_CONFIG.founding
    : (selectedPlan === 'solo' ? PLAN_CONFIG.solo : PLAN_CONFIG.family);
  const dur = cfg.durations.find((d) => d.key === selectedDuration) || cfg.durations[0];
  selectedDuration = dur.key;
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

function renderDurationsGrid(p) {
  if (!el.durationsGrid) return;
  el.durationsGrid.innerHTML = '';
  p.durations.forEach((d) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `dur-btn${d.key === p.durationKey ? ' selected' : ''}`;
    btn.innerHTML =
      `<div class="dur-top"><span>${d.label}</span><span class="dur-price">${d.ron} lei</span></div>` +
      `<div class="dur-note">${d.note || `${p.devices} dispozitiv${p.devices > 1 ? 'e' : ''}`}</div>`;
    btn.addEventListener('click', () => {
      selectedDuration = d.key;
      renderPricingUI();
    });
    el.durationsGrid.appendChild(btn);
  });
}

function renderPricingUI() {
  el.planSolo.classList.toggle('selected', selectedPlan === 'solo' && appliedPromo !== 'FONDATOR');
  el.planFamily.classList.toggle('selected', selectedPlan === 'family' || appliedPromo === 'FONDATOR');
  el.foundingBanner.classList.toggle('hidden', appliedPromo !== 'FONDATOR');

  const p = getEffectivePricing();
  renderDurationsGrid(p);
  el.selectedTotalLabel.textContent = `${p.ron} lei • ${p.name} ${p.durationLabel}`;
  el.revAmountLbl.textContent = `${p.ron} lei`;
  if (el.paypalApiLabel) {
    el.paypalApiLabel.textContent = `Plătește Automat cu PayPal (${p.ron} lei)`;
  }

  if (loadedAccount) {
    const ppHandle = (loadedAccount.paypal_me_handle || 'gagiomen').replace(/^@/, '').trim();
    const revHandle = (loadedAccount.revolut_handle || 'floringagiu').replace(/^@/, '').trim();
    const cur = (loadedAccount.paypal_currency || 'EUR').toUpperCase();

    const revUrl = `https://revolut.me/${encodeURIComponent(revHandle)}`;
    el.btnRevolutLink.href = revUrl;
    if (el.revQrCanvas && typeof window.renderFloQr === 'function') {
      window.renderFloQr(el.revQrCanvas, revUrl);
    }

    const ppAmount = cur === 'RON' ? String(p.ron) : p.eur;
    el.btnPaypalMeLink.href = `https://www.paypal.me/${encodeURIComponent(ppHandle)}/${encodeURIComponent(ppAmount)}${cur}`;
    el.paypalMeLabel.textContent = `💙 Plătește ${p.ron} lei (${ppAmount} ${cur}) prin PayPal.me`;
  }
}

async function loadAccount(code) {
  if (!code) {
    el.finderCard.classList.remove('hidden');
    return;
  }
  currentCode = code.trim();
  try {
    const res = await fetch(`/api/pay/lookup?code=${encodeURIComponent(currentCode)}&plan=${encodeURIComponent(selectedPlan)}&promo=${encodeURIComponent(appliedPromo)}&duration=${encodeURIComponent(selectedDuration)}`);
    const data = await res.json();
    if (!res.ok) {
      el.finderCard.classList.remove('hidden');
      showBanner('err', data.error || 'Cont negăsit.');
      return;
    }

    loadedAccount = data;
    currentCode = data.account_code;
    localStorage.setItem('flolite_account_code', data.account_code);

    el.finderCard.classList.add('hidden');
    el.deviceCard.classList.remove('hidden');
    el.paymentCard.classList.remove('hidden');
    el.voucherCard.classList.remove('hidden');

    el.codeDisplay.textContent = `#${data.account_code}`;
    el.identDisplay.textContent = data.identifier ? `Cont: ${data.identifier}` : 'Cont neasociat încă cu email/PIN (poți seta în player)';
    el.copyAccountLabel.textContent = `ID: #${data.account_code}`;
    el.qrIdHint.textContent = `#${data.account_code}`;

    if (data.status === 'trial_pending') {
      el.pill.className = 'pill';
      el.pill.textContent = 'Trial 48h Pregătit';
      el.meta.textContent = 'Trialul complet de 48h (5 dispozitive + Cloud Sync) pornește abia când apeși Play pe primul stream. Poți alege un pachet mai jos oricând.';
    } else if (data.licensed) {
      el.pill.className = 'pill active';
      if (data.status === 'trial') {
        el.pill.textContent = `Trial activ: ${data.hours_left}h ${data.mins_left}m`;
        el.meta.textContent = `Trial activ (${data.max_devices || 5} dispozitive) până la ${fmtDate(data.expires_at)}. Orice abonament achitat se adaugă peste timpul rămas.`;
      } else {
        const planLabel = data.plan === 'solo' ? 'Solo (1 dev)' : (data.plan === 'founding' ? 'Family FONDATOR (5 dev)' : 'Family (5 dev)');
        el.pill.textContent = `Abonament ${planLabel}`;
        el.meta.textContent = `Abonament ${planLabel} activ până la ${fmtDate(data.expires_at)} (${data.days_left} zile rămase).`;
      }
    } else {
      el.pill.className = 'pill expired';
      el.pill.textContent = 'Expirat';
      el.meta.textContent = `Expirat la ${fmtDate(data.expires_at)}. Alege pachetul dorit și notifică activarea mai jos.`;
    }

    if (data.pending_payment) {
      showBanner('info', `⏳ Există deja o plată în curs de verificare (${data.pending_payment.amount_charged}). Administratorul a fost notificat.`);
    }

    if (data.paypal_enabled) {
      el.btnPaypal.classList.remove('hidden');
      el.btnPaypalMeLink.classList.add('hidden');
    } else {
      el.btnPaypal.classList.add('hidden');
      el.btnPaypalMeLink.classList.remove('hidden');
    }

    renderPricingUI();
  } catch {
    showBanner('err', 'Eroare de conexiune la server.');
  }
}

async function handlePayPalReturnIfPresent() {
  const pp = params.get('pp');
  const token = params.get('token');
  if (pp === 'cancel') {
    showBanner('info', 'Plata PayPal a fost anulată.');
    return;
  }
  if (pp === 'return' && token) {
    showBanner('info', 'Se confirmă plata PayPal...');
    try {
      const res = await fetch('/api/pay/paypal-capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: token }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        showBanner('ok', `✅ Plată confirmată! Contul #${data.account_code} a fost activat (+30 zile).`);
        await loadAccount(data.account_code || currentCode);
      } else {
        showBanner('err', data.error || 'Nu s-a putut confirma captura PayPal.');
      }
    } catch {
      showBanner('err', 'Eroare la verificarea plății PayPal.');
    }
  }
}

el.planSolo.addEventListener('click', () => {
  selectedPlan = 'solo';
  if (appliedPromo === 'FONDATOR') appliedPromo = '';
  renderPricingUI();
});
el.planFamily.addEventListener('click', () => {
  selectedPlan = 'family';
  renderPricingUI();
});
el.btnApplyPromo.addEventListener('click', () => {
  const code = (el.promoInput.value || '').trim().toUpperCase();
  if (code === 'FONDATOR') {
    appliedPromo = 'FONDATOR';
    selectedPlan = 'family';
    renderPricingUI();
    showBanner('ok', '🌟 Cod promo FONDATOR aplicat: tarif 19 lei / lună (Family 5 dispozitive + Cloud Sync).');
  } else {
    appliedPromo = '';
    renderPricingUI();
    showBanner('err', 'Cod promo invalid. Poți folosi codul FONDATOR dacă ai primit invitație.');
  }
});

el.btnCopyId.addEventListener('click', async () => {
  if (!currentCode) return;
  const txt = `#${currentCode}`;
  try {
    await navigator.clipboard.writeText(txt);
    el.btnCopyId.textContent = '✅ Copiat!';
    setTimeout(() => { el.btnCopyId.textContent = '📋 Copiază ID-ul'; }, 2000);
    showBanner('info', `ID-ul ${txt} a fost copiat! Adaugă-l la descrierea transferului Revolut / PayPal.`);
  } catch {
    showBanner('info', `Copiază manual ID-ul: ${txt}`);
  }
});

el.btnNotifyPaid.addEventListener('click', async () => {
  if (!currentCode) return;
  el.btnNotifyPaid.disabled = true;
  const pricing = getEffectivePricing();
  try {
    const res = await fetch('/api/pay/revolut-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_code: currentCode,
        plan: pricing.key,
        duration: pricing.durationKey,
        promo_code: appliedPromo,
        provider: 'transfer',
        sender_name: (el.notifySender.value || '').trim(),
      }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      el.pill.className = 'pill pending';
      el.pill.textContent = 'Plată în verificare';
      showBanner('ok', `✅ Notificare trimisă pentru #${data.account_code} (${pricing.name} • ${pricing.durationLabel} - ${pricing.ron} lei)! Administratorul a primit alerta și va activa contul în cel mai scurt timp.`);
    } else {
      showBanner('err', data.error || 'Nu s-a putut trimite notificarea.');
    }
  } catch {
    showBanner('err', 'Eroare de rețea.');
  }
  el.btnNotifyPaid.disabled = false;
});

el.btnPaypal.addEventListener('click', async () => {
  const pricing = getEffectivePricing();
  el.btnPaypal.disabled = true;
  try {
    const res = await fetch('/api/pay/paypal-create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_code: currentCode, plan: pricing.key, duration: pricing.durationKey, promo_code: appliedPromo }),
    });
    const data = await res.json();
    if (res.ok && data.approve_url) {
      location.href = data.approve_url;
      return;
    }
    showBanner('err', data.error || 'Eroare PayPal.');
  } catch {
    showBanner('err', 'Eroare rețea PayPal.');
  }
  el.btnPaypal.disabled = false;
});

el.btnFindTv.addEventListener('click', () => loadAccount(el.manualInput.value));
el.manualInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') loadAccount(el.manualInput.value);
});

el.btnRedeem.addEventListener('click', async () => {
  const code = (el.voucherInput.value || '').trim().toUpperCase();
  if (!code) return;
  el.btnRedeem.disabled = true;
  try {
    const res = await fetch('/api/tv/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_code: currentCode, code }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      showBanner('ok', `✅ Voucher activat (+${data.days_added} zile)! Contul #${data.account_code} este activ.`);
      el.voucherInput.value = '';
      await loadAccount(currentCode);
    } else {
      showBanner('err', data.error || 'Cod invalid.');
    }
  } catch {
    showBanner('err', 'Eroare la activarea codului.');
  }
  el.btnRedeem.disabled = false;
});

(async () => {
  if (appliedPromo === 'FONDATOR') el.promoInput.value = 'FONDATOR';
  await loadAccount(currentCode);
  await handlePayPalReturnIfPresent();
})();
