const keyInput = document.getElementById('admin-key');
const dashEl = document.getElementById('dash');
const btnLogin = document.getElementById('btn-login');
const btnAutoRefresh = document.getElementById('btn-autorefresh');
const btnLogout = document.getElementById('btn-logout');

const state = {
  activeTab: 'pending',
  historySub: 'payments',
  userPage: 1,
  userTotalPages: 1,
  userFilter: 'all',
  userSearch: '',
  autoRefresh: true,
  autoTimer: null,
  modalAccountId: null,
  modalAccountStatus: 'active',
};

const savedKey = sessionStorage.getItem('flolite_admin_key');
if (savedKey) keyInput.value = savedKey;

const fmtDate = (ms) => (ms ? new Date(Number(ms)).toLocaleString('ro-RO', { dateStyle: 'short', timeStyle: 'short' }) : '-');
function fmtRel(ms) {
  if (!ms) return '-';
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(ms)) / 1000));
  if (diffSec < 60) return `acum ${diffSec}s`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `acum ${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return `acum ${h}h`;
  return `acum ${Math.floor(h / 24)}z`;
}

function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.borderColor = isError ? 'var(--red)' : 'var(--cyan)';
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2800);
}

async function api(path, opts = {}) {
  const key = keyInput.value.trim();
  if (!key) throw new Error('Introdu parola ADMIN_SECRET');
  sessionStorage.setItem('flolite_admin_key', key);
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key, ...(opts.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function makeBadge(text, cls) {
  const sp = document.createElement('span');
  sp.className = `badge ${cls}`;
  sp.textContent = text;
  return sp;
}

function statusMeta(a) {
  const st = a.effective_status || a.status || 'expired';
  if (st === 'active') return { label: `Activ (${a.days_left}z)`, cls: 'b-active' };
  if (st === 'trial_pending') return { label: 'Trial neînceput', cls: 'b-trial' };
  if (st === 'trial') return { label: `Trial ${a.hours_left}h ${a.mins_left}m`, cls: 'b-trial' };
  if (st === 'banned' || st === 'suspended') return { label: 'Blocat', cls: 'b-exp' };
  return { label: 'Expirat', cls: 'b-exp' };
}

function makeCell(tr, text, css = '') {
  const td = document.createElement('td');
  if (css) td.style.cssText = css;
  td.textContent = text;
  tr.appendChild(td);
  return td;
}

// --- Load KPIs ---
async function loadStats() {
  const s = await api('/api/admin/stats');
  document.getElementById('kpi-online').textContent = s.onlineNowCount;
  document.getElementById('kpi-online-sub').textContent = `${s.onlineDevicesCount} dispozitive active (5m)`;
  document.getElementById('kpi-paid').textContent = s.activePaidUsers;
  document.getElementById('kpi-paid-sub').textContent = `Solo: ${s.activePaidSolo} • Family: ${s.activePaidFamily}`;
  document.getElementById('kpi-trial').textContent = s.activeTrialUsers;
  document.getElementById('kpi-trial-sub').textContent = `Pornit: ${s.activeTrialStarted} • Neînceput: ${s.trialPendingUsers}`;
  document.getElementById('kpi-total').textContent = s.totalUsers;
  document.getElementById('kpi-total-sub').textContent = `Expiră <3z: ${s.expiringSoonCount} • Blocați: ${s.blockedUsersCount}`;

  document.getElementById('badge-users').textContent = s.totalUsers;
  document.getElementById('rep-count').textContent = s.openReportsCount;
  const pBadge = document.getElementById('badge-pending');
  pBadge.textContent = s.pendingPaymentsCount;
  pBadge.classList.toggle('alert', s.pendingPaymentsCount > 0);
}

// --- Tab 1: Pending Payments ---
async function loadPendingPayments() {
  const d = await api('/api/admin/licenses?action=pending_payments');
  const list = d.pendingPayments || [];
  document.getElementById('pending-count').textContent = list.length;
  const pBadge = document.getElementById('badge-pending');
  pBadge.textContent = list.length;
  pBadge.classList.toggle('alert', list.length > 0);

  const box = document.getElementById('pending-list');
  box.innerHTML = '';
  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted-sm';
    empty.textContent = '✅ Nu există plăți în așteptare.';
    box.appendChild(empty);
    return;
  }

  for (const p of list) {
    const card = document.createElement('div');
    card.className = 'item-card';

    const top = document.createElement('div');
    top.className = 'row between';
    const left = document.createElement('div');
    left.className = 'row';
    const code = document.createElement('span');
    code.className = 'code-tag';
    code.textContent = `#${p.account_code || p.legacy_pairing_code || '-'}`;
    left.appendChild(code);
    if (p.identifier) {
      const idLbl = document.createElement('span');
      idLbl.className = 'muted-sm';
      idLbl.textContent = p.identifier;
      left.appendChild(idLbl);
    }
    if (p.duplicate_count > 1) {
      left.appendChild(makeBadge(`×${p.duplicate_count} duplicate grupate`, 'b-pending'));
    }
    const amt = makeBadge(p.amount_charged || `${p.amount_ron} RON`, 'b-trial');
    top.append(left, amt);

    const meta = document.createElement('div');
    meta.className = 'muted-sm';
    meta.textContent = `${String(p.provider || '').toUpperCase()} • ${String(p.plan || 'family').toUpperCase()} • ${fmtDate(p.created_at)} (${fmtRel(p.created_at)})`;

    const note = document.createElement('div');
    note.style.cssText = 'font-size:12.5px;color:#E2E8F0;word-break:break-word;';
    note.textContent = p.note || '-';

    const actions = document.createElement('div');
    actions.className = 'row';
    actions.style.marginTop = '4px';

    const bSolo = document.createElement('button');
    bSolo.className = 'ok sm';
    bSolo.textContent = 'Activează Solo +30z';
    bSolo.onclick = () => approvePayment(p, 'solo', 30);

    const bFam = document.createElement('button');
    bFam.className = 'ok sm';
    bFam.textContent = 'Activează Family +30z';
    bFam.onclick = () => approvePayment(p, 'family', 30);

    const bRej = document.createElement('button');
    bRej.className = 'danger sm';
    bRej.textContent = 'Respinge';
    bRej.onclick = () => rejectPayment(p);

    actions.append(bSolo, bFam, bRej);
    if (p.account_id) {
      const bDet = document.createElement('button');
      bDet.className = 'sec sm';
      bDet.textContent = 'Detalii';
      bDet.onclick = () => openAccountModal(p.account_id);
      actions.appendChild(bDet);
    }

    card.append(top, meta, note, actions);
    box.appendChild(card);
  }
}

async function approvePayment(p, plan, days) {
  if (!confirm(`Confirmă activarea ${plan.toUpperCase()} (+${days} zile) pentru #${p.account_code || p.account_id}?`)) return;
  try {
    await api('/api/admin/licenses', {
      method: 'POST',
      body: JSON.stringify({
        action: 'approve_payment',
        payment_id: p.id,
        payment_ids: p.payment_ids || [p.id],
        plan,
        days,
      }),
    });
    showToast(`Activat ${plan.toUpperCase()} +${days}z pentru #${p.account_code || ''}`);
    await refreshActiveData();
  } catch (e) {
    showToast(e.message, true);
  }
}

async function rejectPayment(p) {
  if (!confirm(`Ștergi cererea pending pentru #${p.account_code || p.account_id}?`)) return;
  try {
    await api('/api/admin/licenses', {
      method: 'POST',
      body: JSON.stringify({
        action: 'reject_payment',
        payment_id: p.id,
        payment_ids: p.payment_ids || [p.id],
      }),
    });
    showToast('Cerere pending respinsă.');
    await refreshActiveData();
  } catch (e) {
    showToast(e.message, true);
  }
}

// --- Tab 2: Live Radar ---
async function loadLiveRadar() {
  const d = await api('/api/admin/live-radar');
  const items = d.active || [];
  document.getElementById('badge-radar').textContent = items.length;
  document.getElementById('radar-subtitle').textContent = `${items.length} dispozitive active în ultimele ${d.windowMinutes || 10} minute`;

  const box = document.getElementById('radar-list');
  box.innerHTML = '';
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted-sm';
    empty.textContent = 'Niciun dispozitiv activ în ultimele 10 minute.';
    box.appendChild(empty);
    return;
  }

  for (const r of items) {
    const card = document.createElement('div');
    card.className = 'item-card';

    const top = document.createElement('div');
    top.className = 'row between';
    const accLeft = document.createElement('div');
    const code = document.createElement('span');
    code.className = 'code-tag';
    code.textContent = `#${r.accountCode || '-'}`;
    const mail = document.createElement('div');
    mail.className = 'muted-sm';
    mail.textContent = r.identifier || String(r.plan || '').toUpperCase();
    accLeft.append(code, mail);

    const timeBadge = makeBadge(fmtRel(r.lastSeenAt), 'b-active');
    top.append(accLeft, timeBadge);

    const devRow = document.createElement('div');
    devRow.className = 'row';
    const platBadge = makeBadge(r.platform || 'Android', r.platform === 'Android TV' ? 'b-trial' : 'b-muted');
    const devTxt = document.createElement('span');
    devTxt.style.cssText = 'font-size:12.5px;font-weight:700;color:#E2E8F0;';
    devTxt.textContent = `${r.deviceModel || 'Dispozitiv'}${r.appVersion ? ` • v${r.appVersion}` : ''}`;
    devRow.append(platBadge, devTxt);

    const streamBox = document.createElement('div');
    const stPill = document.createElement('span');
    stPill.className = 'stream-pill';
    stPill.textContent = r.currentStream && r.currentStream !== 'În meniu' ? `▶ ${r.currentStream}` : '🏠 În meniu';
    streamBox.appendChild(stPill);

    const foot = document.createElement('div');
    foot.className = 'row between';
    const ipLbl = document.createElement('span');
    ipLbl.className = 'muted-sm';
    ipLbl.textContent = r.lastIp ? `IP: ${r.lastIp}` : '';
    const btnDet = document.createElement('button');
    btnDet.className = 'sec sm';
    btnDet.textContent = 'Detalii Cont';
    btnDet.onclick = () => openAccountModal(r.accountId);
    foot.append(ipLbl, btnDet);

    card.append(top, devRow, streamBox, foot);
    box.appendChild(card);
  }
}

// --- Tab 3: Users (Paginated + Search + Filter) ---
async function loadUsers() {
  const qs = new URLSearchParams({
    page: String(state.userPage),
    limit: '50',
    filter: state.userFilter,
    search: state.userSearch,
  });
  const d = await api(`/api/admin/licenses?${qs.toString()}`);
  state.userPage = d.page || 1;
  state.userTotalPages = d.totalPages || 1;

  document.getElementById('users-total-lbl').textContent = d.totalCount;
  document.getElementById('page-info').textContent = `Pagina ${state.userPage} din ${state.userTotalPages} (Total: ${d.totalCount})`;
  document.getElementById('btn-prev-page').disabled = state.userPage <= 1;
  document.getElementById('btn-next-page').disabled = state.userPage >= state.userTotalPages;

  const users = d.users || [];
  const tbody = document.getElementById('users-table-body');
  const mobBox = document.getElementById('users-mobile-list');
  tbody.innerHTML = '';
  mobBox.innerHTML = '';

  if (users.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted-sm';
    empty.textContent = 'Niciun utilizator găsit pentru filtrul curent.';
    mobBox.appendChild(empty);
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.className = 'muted-sm';
    td.textContent = 'Niciun utilizator găsit.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const a of users) {
    const sm = statusMeta(a);
    const ident = a.identifier || (a.legacy_pairing_code ? `Migrat (${a.legacy_pairing_code})` : 'Fără email/PIN');
    const planTxt = `${String(a.plan || 'trial').toUpperCase()} (${a.active_devices || 0}/${a.max_devices || 1})`;

    // Desktop row
    const tr = document.createElement('tr');
    tr.className = 'user-row';
    tr.onclick = () => openAccountModal(a.id);
    makeCell(tr, `#${a.account_code}`, 'color:var(--cyan);font-weight:800');
    makeCell(tr, ident);
    makeCell(tr, planTxt);
    const tdSt = document.createElement('td');
    tdSt.appendChild(makeBadge(sm.label, sm.cls));
    tr.appendChild(tdSt);
    makeCell(tr, fmtDate(a.expires_at));
    makeCell(tr, fmtRel(a.last_seen_at));
    tbody.appendChild(tr);

    // Mobile card
    const card = document.createElement('div');
    card.className = 'item-card clickable';
    card.onclick = () => openAccountModal(a.id);
    const r1 = document.createElement('div');
    r1.className = 'row between';
    const cSpan = document.createElement('span');
    cSpan.className = 'code-tag';
    cSpan.textContent = `#${a.account_code}`;
    r1.append(cSpan, makeBadge(sm.label, sm.cls));
    const r2 = document.createElement('div');
    r2.className = 'muted-sm';
    r2.textContent = `${ident} • ${planTxt}`;
    const r3 = document.createElement('div');
    r3.className = 'muted-sm';
    r3.textContent = `Expiră: ${fmtDate(a.expires_at)} • Activ ${fmtRel(a.last_seen_at)}`;
    card.append(r1, r2, r3);
    mobBox.appendChild(card);
  }
}

// --- Tab 4: History, QA Reports, Vouchers, Chat ---
async function loadHistoryTab() {
  const [hist, chat] = await Promise.all([
    api('/api/admin/licenses?action=history'),
    api('/api/chat').catch(() => null),
  ]);

  // Processed Payments & Admin Activations
  const tbPay = document.getElementById('tb-history-payments');
  const mobPay = document.getElementById('history-payments-mobile');
  tbPay.innerHTML = '';
  mobPay.innerHTML = '';
  for (const p of hist.payments || []) {
    const accTxt = `#${p.account_code || p.legacy_pairing_code || '-'}${p.identifier ? ` (${p.identifier})` : ''}`;
    const metTxt = `${String(p.provider || '').toUpperCase()} • ${String(p.plan || 'family').toUpperCase()}`;
    const amtTxt = p.amount_charged || `${p.amount_ron} RON`;

    const tr = document.createElement('tr');
    makeCell(tr, fmtDate(p.created_at));
    makeCell(tr, accTxt, 'font-weight:700;color:var(--cyan)');
    makeCell(tr, metTxt);
    makeCell(tr, amtTxt);
    const tdSt = document.createElement('td');
    tdSt.appendChild(makeBadge(p.status, p.status === 'completed' ? 'b-active' : 'b-muted'));
    tr.appendChild(tdSt);
    makeCell(tr, p.note || '-', 'white-space:normal;min-width:200px;');
    tbPay.appendChild(tr);

    const card = document.createElement('div');
    card.className = 'item-card';
    const top = document.createElement('div');
    top.className = 'row between';
    const cTag = document.createElement('span');
    cTag.className = 'code-tag';
    cTag.textContent = accTxt;
    top.append(cTag, makeBadge(amtTxt, 'b-active'));
    const sub = document.createElement('div');
    sub.className = 'muted-sm';
    sub.textContent = `${metTxt} • ${fmtDate(p.created_at)}`;
    const nt = document.createElement('div');
    nt.style.cssText = 'font-size:12px;color:#CBD5E1;';
    nt.textContent = p.note || '-';
    card.append(top, sub, nt);
    mobPay.appendChild(card);
  }

  // Stream Reports
  const tbRep = document.getElementById('tb-reports');
  const mobRep = document.getElementById('reports-mobile-list');
  tbRep.innerHTML = '';
  mobRep.innerHTML = '';
  let openRep = 0;
  for (const r of hist.stream_reports || []) {
    if (r.status === 'open') openRep++;
    const tr = document.createElement('tr');
    makeCell(tr, fmtDate(r.created_at));
    makeCell(tr, String(r.platform || 'web').toUpperCase());
    makeCell(tr, r.channel_name || '', 'font-weight:700');
    makeCell(tr, r.reason || '');
    const tdSt = document.createElement('td');
    tdSt.appendChild(makeBadge(r.status, r.status === 'open' ? 'b-pending' : 'b-active'));
    tr.appendChild(tdSt);
    const tdAct = document.createElement('td');
    tdAct.className = 'row';
    if (r.status === 'open') {
      const bOk = document.createElement('button');
      bOk.className = 'ok sm';
      bOk.textContent = '✅ Rezolvat';
      bOk.onclick = () => resolveReport(r.id, 'resolve');
      tdAct.appendChild(bOk);
    }
    const bDel = document.createElement('button');
    bDel.className = 'danger sm';
    bDel.textContent = '🗑️';
    bDel.onclick = () => resolveReport(r.id, 'delete');
    tdAct.appendChild(bDel);
    tr.appendChild(tdAct);
    tbRep.appendChild(tr);

    const card = document.createElement('div');
    card.className = 'item-card';
    const top = document.createElement('div');
    top.className = 'row between';
    const title = document.createElement('strong');
    title.textContent = `${r.channel_name || ''} (${String(r.platform || '').toUpperCase()})`;
    top.append(title, makeBadge(r.status, r.status === 'open' ? 'b-pending' : 'b-active'));
    const rsn = document.createElement('div');
    rsn.className = 'muted-sm';
    rsn.textContent = `${r.reason || ''} • ${fmtDate(r.created_at)}`;
    const actRow = document.createElement('div');
    actRow.className = 'row';
    if (r.status === 'open') {
      const b1 = document.createElement('button'); b1.className = 'ok sm'; b1.textContent = '✅ Rezolvat'; b1.onclick = () => resolveReport(r.id, 'resolve');
      actRow.appendChild(b1);
    }
    const b2 = document.createElement('button'); b2.className = 'danger sm'; b2.textContent = 'Șterge'; b2.onclick = () => resolveReport(r.id, 'delete');
    actRow.appendChild(b2);
    card.append(top, rsn, actRow);
    mobRep.appendChild(card);
  }
  document.getElementById('rep-count').textContent = openRep;

  // Vouchers
  const tbCodes = document.getElementById('tb-codes');
  tbCodes.innerHTML = '';
  for (const c of hist.activation_codes || []) {
    const tr = document.createElement('tr');
    makeCell(tr, c.code, 'font-weight:700;color:var(--cyan)');
    makeCell(tr, String(c.plan || 'family').toUpperCase());
    makeCell(tr, `${c.days}z`);
    const tdSt = document.createElement('td');
    tdSt.appendChild(makeBadge(c.status, c.status === 'unused' ? 'b-active' : 'b-exp'));
    tr.appendChild(tdSt);
    makeCell(tr, fmtDate(c.created_at));
    tbCodes.appendChild(tr);
  }

  // Chat
  if (chat) {
    const pinEl = document.getElementById('admin-chat-pinned');
    pinEl.textContent = chat.pinned ? `📌 Anunț fixat activ: "${chat.pinned.message}"` : 'Niciun anunț fixat activ.';
    const tbChat = document.getElementById('tb-chat');
    tbChat.innerHTML = '';
    for (const m of (chat.messages || []).slice().reverse()) {
      const tr = document.createElement('tr');
      makeCell(tr, fmtDate(m.created_at));
      makeCell(tr, m.author_name || '', m.is_admin ? 'color:var(--cyan);font-weight:800' : 'font-weight:700');
      makeCell(tr, m.is_admin ? '👑 Admin' : (m.plan_badge || 'Trial'));
      makeCell(tr, m.message || '', 'white-space:normal;min-width:200px;');
      const tdAct = document.createElement('td');
      tdAct.className = 'row';
      const bPin = document.createElement('button'); bPin.className = 'warn sm'; bPin.textContent = '📌';
      bPin.onclick = async () => { await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'pin', id: m.id }) }); loadHistoryTab(); };
      const bDel = document.createElement('button'); bDel.className = 'danger sm'; bDel.textContent = '🗑️';
      bDel.onclick = async () => { await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'delete', id: m.id }) }); loadHistoryTab(); };
      tdAct.append(bPin, bDel);
      tr.appendChild(tdAct);
      tbChat.appendChild(tr);
    }
  }
}

async function resolveReport(reportId, mode) {
  try {
    await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'resolve_report', report_id: reportId, mode }) });
    showToast(mode === 'delete' ? 'Raport șters.' : 'Raport marcat rezolvat.');
    await loadHistoryTab();
    await loadStats();
  } catch (e) {
    showToast(e.message, true);
  }
}

// --- Account Details Modal ---
async function openAccountModal(accountId) {
  if (!accountId) return;
  try {
    const d = await api(`/api/admin/licenses?action=account_details&account_id=${encodeURIComponent(accountId)}`);
    const a = d.account;
    state.modalAccountId = a.id;
    state.modalAccountStatus = a.status;

    document.getElementById('m-code').textContent = `#${a.account_code}`;
    document.getElementById('m-ident').textContent = a.identifier || (a.legacy_pairing_code ? `Migrat (${a.legacy_pairing_code})` : 'Cont fără email/PIN');
    document.getElementById('m-exp-lbl').textContent = `Expiră: ${fmtDate(a.expires_at)}`;
    document.getElementById('m-meta-id').textContent = a.id;

    const stWrap = document.getElementById('m-status-wrap');
    stWrap.innerHTML = '';
    const sm = statusMeta(a);
    stWrap.appendChild(makeBadge(sm.label, sm.cls));
    stWrap.appendChild(makeBadge(`${String(a.plan || 'trial').toUpperCase()}`, 'b-muted'));
    if (a.trial_already_claimed) {
      const claimTxt = a.trial_device_claim && a.trial_device_claim.first_flo_id
        ? `Trial deja revendicat anterior (pe #${a.trial_device_claim.first_flo_id})`
        : 'Trial deja revendicat anterior';
      stWrap.appendChild(makeBadge(claimTxt, 'b-err'));
    }

    const planSel = document.getElementById('m-plan');
    planSel.value = ['solo', 'family', 'founding'].includes(String(a.plan || '').toLowerCase())
      ? String(a.plan).toLowerCase()
      : 'family';
    document.getElementById('m-custom-days').value = '';

    const banBtn = document.getElementById('btn-m-ban');
    const isBanned = a.status === 'banned' || a.status === 'suspended';
    banBtn.textContent = isBanned ? '🔓 Deblochează cont' : '🚫 Blochează cont';
    banBtn.className = isBanned ? 'ok' : 'danger';

    const devs = d.devices || [];
    document.getElementById('m-dev-count').textContent = `${devs.length}/${a.max_devices || 5}`;
    const devList = document.getElementById('m-devices-list');
    devList.innerHTML = '';
    if (devs.length === 0) {
      const em = document.createElement('div');
      em.className = 'muted-sm';
      em.textContent = 'Niciun dispozitiv conectat.';
      devList.appendChild(em);
    } else {
      for (const dev of devs) {
        const row = document.createElement('div');
        row.className = 'device-item';
        const info = document.createElement('div');
        const title = document.createElement('div');
        title.style.cssText = 'font-size:13px;font-weight:700;';
        title.textContent = `${dev.device_label} (${dev.platform}${dev.app_version ? ` • v${dev.app_version}` : ''})`;
        const sub = document.createElement('div');
        sub.className = 'muted-sm';
        sub.textContent = `${dev.current_stream && dev.current_stream !== 'În meniu' ? `▶ ${dev.current_stream} • ` : ''}Activ ${fmtRel(dev.last_seen_at)}${dev.last_ip ? ` • IP ${dev.last_ip}` : ''}`;
        info.append(title, sub);

        const bDel = document.createElement('button');
        bDel.className = 'danger sm';
        bDel.textContent = 'Șterge dispozitiv';
        bDel.onclick = async () => {
          if (!confirm(`Deconectezi dispozitivul "${dev.device_label}" din contul #${a.account_code}?`)) return;
          try {
            await api('/api/admin/licenses', {
              method: 'POST',
              body: JSON.stringify({ action: 'remove_device', account_id: a.id, device_id: dev.device_id }),
            });
            showToast('Dispozitiv eliminat din slot.');
            await openAccountModal(a.id);
            await refreshActiveData();
          } catch (err) {
            showToast(err.message, true);
          }
        };
        row.append(info, bDel);
        devList.appendChild(row);
      }
    }

    const payList = document.getElementById('m-payments-list');
    payList.innerHTML = '';
    const pays = d.payments || [];
    if (pays.length === 0) {
      const em = document.createElement('div');
      em.className = 'muted-sm';
      em.textContent = 'Fără plăți înregistrate.';
      payList.appendChild(em);
    } else {
      for (const p of pays.slice(0, 8)) {
        const line = document.createElement('div');
        line.className = 'muted-sm';
        line.textContent = `${fmtDate(p.created_at)} • ${p.amount_charged || `${p.amount_ron} RON`} • ${p.status} • ${p.note || ''}`;
        payList.appendChild(line);
      }
    }

    document.getElementById('acc-modal').classList.remove('hidden');
  } catch (e) {
    showToast(e.message, true);
  }
}

async function applyModalDays(days) {
  if (!state.modalAccountId || !Number.isFinite(days) || days === 0) {
    showToast('Introdu un număr valid de zile (diferit de 0)', true);
    return;
  }
  const plan = document.getElementById('m-plan').value || 'family';
  if (days < 0 && !confirm(`Scazi ${Math.abs(days)} zile din abonament?`)) return;
  try {
    await api('/api/admin/licenses', {
      method: 'POST',
      body: JSON.stringify({ action: 'extend', account_id: state.modalAccountId, plan, days }),
    });
    showToast(`Actualizat (${days > 0 ? `+${days}` : days} zile pe ${plan.toUpperCase()})`);
    await openAccountModal(state.modalAccountId);
    await refreshActiveData();
  } catch (e) {
    showToast(e.message, true);
  }
}

// --- Orchestrator ---
async function refreshActiveData() {
  await loadStats();
  if (state.activeTab === 'pending') await loadPendingPayments();
  else if (state.activeTab === 'radar') await loadLiveRadar();
  else if (state.activeTab === 'users') await loadUsers();
  else if (state.activeTab === 'history') await loadHistoryTab();
  document.getElementById('last-sync-lbl').textContent = `Actualizat: ${new Date().toLocaleTimeString('ro-RO')}`;
}

async function fullLoginAndRefresh() {
  try {
    await loadStats();
    dashEl.classList.remove('hidden');
    btnAutoRefresh.classList.remove('hidden');
    btnLogout.classList.remove('hidden');
    await Promise.all([
      loadPendingPayments(),
      loadLiveRadar().catch(() => {}),
      state.activeTab === 'users' ? loadUsers() : Promise.resolve(),
      state.activeTab === 'history' ? loadHistoryTab() : Promise.resolve(),
    ]);
    document.getElementById('last-sync-lbl').textContent = `Actualizat: ${new Date().toLocaleTimeString('ro-RO')}`;
    restartAutoRefresh();
  } catch (e) {
    showToast(e.message, true);
  }
}

function restartAutoRefresh() {
  clearInterval(state.autoTimer);
  if (state.autoRefresh && sessionStorage.getItem('flolite_admin_key')) {
    state.autoTimer = setInterval(() => {
      if (!document.hidden && !dashEl.classList.contains('hidden')) {
        refreshActiveData().catch(() => {});
      }
    }, 30000);
  }
}

function switchTab(tab) {
  state.activeTab = tab;
  for (const b of document.querySelectorAll('.tab-btn')) {
    b.classList.toggle('active', b.dataset.tab === tab);
  }
  for (const name of ['pending', 'radar', 'users', 'history']) {
    document.getElementById(`tab-${name}`).classList.toggle('hidden', name !== tab);
  }
  refreshActiveData().catch((e) => showToast(e.message, true));
}

// --- Event Bindings ---
btnLogin.onclick = fullLoginAndRefresh;
keyInput.onkeydown = (e) => { if (e.key === 'Enter') fullLoginAndRefresh(); };

btnAutoRefresh.onclick = () => {
  state.autoRefresh = !state.autoRefresh;
  btnAutoRefresh.textContent = `Auto 30s: ${state.autoRefresh ? 'ON' : 'OFF'}`;
  restartAutoRefresh();
};

btnLogout.onclick = () => {
  sessionStorage.removeItem('flolite_admin_key');
  keyInput.value = '';
  clearInterval(state.autoTimer);
  dashEl.classList.add('hidden');
  btnAutoRefresh.classList.add('hidden');
  btnLogout.classList.add('hidden');
  document.getElementById('last-sync-lbl').textContent = 'Neautentificat';
};

for (const btn of document.querySelectorAll('.tab-btn')) {
  btn.onclick = () => switchTab(btn.dataset.tab);
}

for (const btn of document.querySelectorAll('#users-filters .filter-pill')) {
  btn.onclick = () => {
    for (const x of document.querySelectorAll('#users-filters .filter-pill')) x.classList.remove('active');
    btn.classList.add('active');
    state.userFilter = btn.dataset.filter || 'all';
    state.userPage = 1;
    loadUsers().catch((e) => showToast(e.message, true));
  };
}

let searchDebounce = null;
document.getElementById('users-search').oninput = (e) => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => {
    state.userSearch = e.target.value.trim();
    state.userPage = 1;
    loadUsers().catch((err) => showToast(err.message, true));
  }, 260);
};

document.getElementById('btn-prev-page').onclick = () => {
  if (state.userPage > 1) {
    state.userPage -= 1;
    loadUsers().catch((e) => showToast(e.message, true));
  }
};
document.getElementById('btn-next-page').onclick = () => {
  if (state.userPage < state.userTotalPages) {
    state.userPage += 1;
    loadUsers().catch((e) => showToast(e.message, true));
  }
};

for (const btn of document.querySelectorAll('#history-subtabs .filter-pill')) {
  btn.onclick = () => {
    for (const x of document.querySelectorAll('#history-subtabs .filter-pill')) x.classList.remove('active');
    btn.classList.add('active');
    const sub = btn.dataset.sub;
    for (const k of ['payments', 'reports', 'vouchers', 'chat']) {
      document.getElementById(`sub-${k}`).classList.toggle('hidden', k !== sub);
    }
  };
}

document.getElementById('btn-gen-codes').onclick = async () => {
  try {
    const count = Number(document.getElementById('gen-count').value || 5);
    const days = Number(document.getElementById('gen-days').value || 30);
    const plan = document.getElementById('gen-plan').value || 'family';
    await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'generate_codes', count, days, plan }) });
    showToast(`Generate ${count} coduri ${plan.toUpperCase()}.`);
    await loadHistoryTab();
  } catch (e) { showToast(e.message, true); }
};

document.getElementById('btn-admin-chat-send').onclick = async () => {
  const inp = document.getElementById('admin-chat-msg');
  const message = (inp.value || '').trim();
  if (!message) return;
  await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'send', message }) });
  inp.value = '';
  loadHistoryTab();
};
document.getElementById('btn-admin-chat-pin').onclick = async () => {
  const inp = document.getElementById('admin-chat-msg');
  const message = (inp.value || '').trim();
  if (!message) return;
  await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'pin_text', message }) });
  inp.value = '';
  loadHistoryTab();
};
document.getElementById('btn-admin-chat-unpin').onclick = async () => {
  await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'unpin' }) });
  loadHistoryTab();
};

// Modal actions
document.getElementById('btn-close-modal').onclick = () => document.getElementById('acc-modal').classList.add('hidden');
document.getElementById('acc-modal').onclick = (e) => {
  if (e.target.id === 'acc-modal') document.getElementById('acc-modal').classList.add('hidden');
};
for (const b of document.querySelectorAll('[data-quick-days]')) {
  b.onclick = () => applyModalDays(Number(b.dataset.quickDays));
}
document.getElementById('btn-m-apply-days').onclick = () => {
  const val = Number(document.getElementById('m-custom-days').value);
  applyModalDays(val);
};
document.getElementById('btn-m-trial24').onclick = async () => {
  if (!state.modalAccountId) return;
  try {
    await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'extend_trial_24h', account_id: state.modalAccountId }) });
    showToast('Trial prelungit +24h.');
    await openAccountModal(state.modalAccountId);
    await refreshActiveData();
  } catch (e) { showToast(e.message, true); }
};
document.getElementById('btn-m-trial48').onclick = async () => {
  if (!state.modalAccountId) return;
  try {
    await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'grant_trial_48h', account_id: state.modalAccountId }) });
    showToast('Trial manual +48h acordat!');
    await openAccountModal(state.modalAccountId);
    await refreshActiveData();
  } catch (e) { showToast(e.message, true); }
};

let cleanupCandidates = [];
const closeCleanupModal = () => document.getElementById('cleanup-modal').classList.add('hidden');
document.getElementById('btn-close-cleanup').onclick = closeCleanupModal;
document.getElementById('btn-cancel-cleanup').onclick = closeCleanupModal;
document.getElementById('cleanup-modal').onclick = (e) => {
  if (e.target.id === 'cleanup-modal') closeCleanupModal();
};

document.getElementById('btn-cleanup-ghosts').onclick = async () => {
  const modal = document.getElementById('cleanup-modal');
  const listEl = document.getElementById('cleanup-preview-list');
  const sumEl = document.getElementById('cleanup-summary');
  const cntEl = document.getElementById('cleanup-count-lbl');
  const confirmBtn = document.getElementById('btn-confirm-cleanup');
  cleanupCandidates = [];
  listEl.innerHTML = '';
  cntEl.textContent = '0';
  confirmBtn.disabled = true;
  sumEl.textContent = 'Se caută conturile eligibile...';
  modal.classList.remove('hidden');

  try {
    const d = await api('/api/admin/licenses?action=cleanup_ghost_trials_preview');
    cleanupCandidates = d.candidates || [];
    cntEl.textContent = String(cleanupCandidates.length);
    sumEl.textContent = cleanupCandidates.length === 0
      ? 'Nu există conturi fantomă (>7 zile, 0 plăți, 0 activitate).'
      : `Au fost găsite ${cleanupCandidates.length} conturi elegibile pentru ștergere sigură.`;

    if (cleanupCandidates.length === 0) {
      const em = document.createElement('div');
      em.className = 'muted-sm';
      em.textContent = 'Baza de date este curată.';
      listEl.appendChild(em);
    } else {
      for (const c of cleanupCandidates) {
        const item = document.createElement('div');
        item.className = 'device-item';
        const left = document.createElement('div');
        const t = document.createElement('div');
        t.style.cssText = 'font-size:13px;font-weight:700;';
        t.textContent = `#${c.account_code} • ${c.email || c.identifier || 'fără email'}`;
        const s = document.createElement('div');
        s.className = 'muted-sm';
        s.textContent = `Creat: ${fmtDate(c.created_at)} • Ultima activitate: ${fmtDate(c.last_seen_at)} • Status: ${c.status}`;
        left.append(t, s);
        item.appendChild(left);
        listEl.appendChild(item);
      }
      confirmBtn.disabled = false;
      confirmBtn.textContent = `Confirmă ștergerea (${cleanupCandidates.length} conturi)`;
    }
  } catch (e) {
    sumEl.textContent = e.message || 'Eroare la încărcarea previzualizării.';
    showToast(e.message, true);
  }
};

document.getElementById('btn-confirm-cleanup').onclick = async () => {
  if (!cleanupCandidates.length) return;
  const ids = cleanupCandidates.map((c) => c.id);
  const confirmBtn = document.getElementById('btn-confirm-cleanup');
  confirmBtn.disabled = true;
  try {
    const res = await api('/api/admin/licenses', {
      method: 'POST',
      body: JSON.stringify({ action: 'cleanup_ghost_trials_execute', account_ids: ids }),
    });
    showToast(`Șterse în siguranță: ${res.deleted_count || 0} conturi neîncepute.`);
    closeCleanupModal();
    await refreshActiveData();
  } catch (e) {
    showToast(e.message, true);
    confirmBtn.disabled = false;
  }
};
document.getElementById('btn-m-ban').onclick = async () => {
  if (!state.modalAccountId) return;
  const isBanned = state.modalAccountStatus === 'banned' || state.modalAccountStatus === 'suspended';
  const next = isBanned ? 'active' : 'banned';
  if (!confirm(isBanned ? 'Deblochezi acest cont?' : 'Blochezi accesul acestui cont?')) return;
  try {
    await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'set_status', account_id: state.modalAccountId, status: next }) });
    showToast(isBanned ? 'Cont deblocat.' : 'Cont blocat.');
    await openAccountModal(state.modalAccountId);
    await refreshActiveData();
  } catch (e) { showToast(e.message, true); }
};

if (savedKey) fullLoginAndRefresh();
