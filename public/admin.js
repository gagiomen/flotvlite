const keyInput = document.getElementById('admin-key');
const saved = sessionStorage.getItem('flolite_admin_key');
if (saved) keyInput.value = saved;

let cachedAccounts = [];
const fmt = (ms) => (ms ? new Date(ms).toLocaleString('ro-RO') : '-');

async function api(path, opts = {}) {
  const key = keyInput.value.trim();
  sessionStorage.setItem('flolite_admin_key', key);
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key, ...(opts.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const addCell = (tr, txt, styleCss = '') => {
  const td = document.createElement('td');
  if (styleCss) td.style.cssText = styleCss;
  td.textContent = txt;
  tr.appendChild(td);
  return td;
};

function renderAccounts(filterStr = '') {
  const q = filterStr.trim().toLowerCase();
  const tbAcc = document.getElementById('tb-accounts');
  tbAcc.innerHTML = '';
  const list = cachedAccounts.filter((a) => {
    if (!q) return true;
    return (
      String(a.account_code || '').toLowerCase().includes(q) ||
      String(a.identifier || '').toLowerCase().includes(q) ||
      String(a.legacy_pairing_code || '').toLowerCase().includes(q)
    );
  });
  document.getElementById('acc-count').textContent = list.length;

  for (const a of list) {
    const tr = document.createElement('tr');
    addCell(tr, `#${a.account_code}`, 'color:var(--cyan);font-weight:800');
    addCell(tr, a.identifier || (a.legacy_pairing_code ? `Migrat (${a.legacy_pairing_code})` : 'Fără email/PIN'));
    addCell(tr, `${a.plan} (${a.active_devices || 0}/${a.max_devices || 1} dev)`);

    const tdSt = document.createElement('td');
    const sp = document.createElement('span');
    const st = a.effective_status || a.status;
    sp.className = `badge ${st === 'active' ? 'b-active' : st.startsWith('trial') ? 'b-trial' : 'b-exp'}`;
    if (st === 'trial_pending') sp.textContent = 'Trial 48h neînceput';
    else if (st === 'trial') sp.textContent = `Trial: ${a.hours_left}h ${a.mins_left}m`;
    else if (st === 'active') sp.textContent = `Activ (${a.days_left}z)`;
    else sp.textContent = st;
    tdSt.appendChild(sp);
    tr.appendChild(tdSt);

    addCell(tr, fmt(a.expires_at));

    const tdAct = document.createElement('td');
    tdAct.className = 'row';
    const bSolo = document.createElement('button');
    bSolo.className = 'ok'; bSolo.dataset.act = 'solo_30'; bSolo.dataset.acc = a.id; bSolo.textContent = '+30 Zile Solo';
    const bFam = document.createElement('button');
    bFam.className = 'ok'; bFam.dataset.act = 'family_30'; bFam.dataset.acc = a.id; bFam.textContent = '+30 Zile Family';
    const bTrial = document.createElement('button');
    bTrial.className = 'sec'; bTrial.dataset.act = 'trial_24h'; bTrial.dataset.acc = a.id; bTrial.textContent = 'Prelungește Trial +24h';
    const bBan = document.createElement('button');
    bBan.className = 'danger'; bBan.dataset.act = a.status === 'banned' ? 'unban' : 'ban'; bBan.dataset.acc = a.id;
    bBan.textContent = a.status === 'banned' ? 'Deblochează' : 'Blochează';
    tdAct.append(bSolo, bFam, bTrial, bBan);
    tr.appendChild(tdAct);
    tbAcc.appendChild(tr);
  }
}

async function refresh() {
  try {
    const d = await api('/api/admin/licenses');
    document.getElementById('dash').classList.remove('hidden');

    // 1. Payments
    const tbPay = document.getElementById('tb-payments');
    tbPay.innerHTML = '';
    let pendingCnt = 0;
    for (const p of d.payments || []) {
      const pending = p.status === 'pending';
      if (pending) pendingCnt++;
      const tr = document.createElement('tr');
      addCell(tr, fmt(p.created_at));
      addCell(tr, `#${p.account_code || p.pairing_code || '-'}${p.identifier ? ` (${p.identifier})` : ''}`, 'font-weight:700');
      addCell(tr, `${p.provider || ''} • ${(p.plan || 'family').toUpperCase()}`);
      addCell(tr, p.amount_charged || `${p.amount_ron} RON`);
      const tdSt = document.createElement('td');
      const sp = document.createElement('span');
      sp.className = `badge ${pending ? 'b-pending' : 'b-active'}`;
      sp.textContent = pending ? '⏳ PENDING VERIFICARE' : p.status;
      tdSt.appendChild(sp);
      tr.appendChild(tdSt);
      addCell(tr, p.note || '');
      const tdAct = document.createElement('td');
      tdAct.className = 'row';
      if (pending) {
        const b1 = document.createElement('button'); b1.className = 'ok'; b1.dataset.approve = p.id; b1.dataset.plan = p.plan || 'family';
        b1.textContent = `✅ Activează ${(p.plan || 'family').toUpperCase()} +30z`;
        const bDel = document.createElement('button'); bDel.className = 'danger'; bDel.dataset.reject = p.id; bDel.textContent = '❌ Respinge';
        tdAct.append(b1, bDel);
      } else {
        tdAct.textContent = '-';
      }
      tr.appendChild(tdAct);
      tbPay.appendChild(tr);
    }
    document.getElementById('pending-count').textContent = pendingCnt;

    // 2. Accounts
    cachedAccounts = d.accounts || [];
    renderAccounts(document.getElementById('acc-search').value);

    // 3. Stream Reports
    const tbRep = document.getElementById('tb-reports');
    tbRep.innerHTML = '';
    let openRep = 0;
    for (const r of d.stream_reports || []) {
      if (r.status === 'open') openRep++;
      const tr = document.createElement('tr');
      addCell(tr, fmt(r.created_at));
      addCell(tr, (r.platform || 'web').toUpperCase());
      addCell(tr, r.channel_name || '', 'font-weight:700');
      addCell(tr, r.reason || '');
      addCell(tr, (r.stream_url || '').slice(0, 50));
      const tdSt = document.createElement('td');
      const sp = document.createElement('span');
      sp.className = `badge ${r.status === 'open' ? 'b-pending' : 'b-active'}`;
      sp.textContent = r.status;
      tdSt.appendChild(sp);
      tr.appendChild(tdSt);
      const tdAct = document.createElement('td');
      tdAct.className = 'row';
      if (r.status === 'open') {
        const bOk = document.createElement('button'); bOk.className = 'ok'; bOk.dataset.repOk = r.id; bOk.textContent = '✅ Rezolvat';
        tdAct.appendChild(bOk);
      }
      const bDel = document.createElement('button'); bDel.className = 'danger'; bDel.dataset.repDel = r.id; bDel.textContent = '🗑️';
      tdAct.appendChild(bDel);
      tr.appendChild(tdAct);
      tbRep.appendChild(tr);
    }
    document.getElementById('rep-count').textContent = openRep;

    // 4. Vouchers
    const tbCodes = document.getElementById('tb-codes');
    tbCodes.innerHTML = '';
    for (const c of d.activation_codes || []) {
      const tr = document.createElement('tr');
      addCell(tr, c.code, 'font-weight:700');
      addCell(tr, (c.plan || 'family').toUpperCase());
      addCell(tr, String(c.days));
      const tdSt = document.createElement('td');
      const sp = document.createElement('span');
      sp.className = `badge ${c.status === 'unused' ? 'b-active' : 'b-exp'}`;
      sp.textContent = c.status;
      tdSt.appendChild(sp);
      tr.appendChild(tdSt);
      addCell(tr, fmt(c.created_at));
      tbCodes.appendChild(tr);
    }

    // 5. Community Live Chat
    try {
      const chatData = await api('/api/chat');
      const pinEl = document.getElementById('admin-chat-pinned');
      if (pinEl) {
        pinEl.textContent = chatData.pinned ? `📌 Anunț fixat activ: "${chatData.pinned.message}"` : 'Niciun anunț fixat activ.';
      }
      const tbChat = document.getElementById('tb-chat');
      if (tbChat) {
        tbChat.innerHTML = '';
        for (const m of (chatData.messages || []).slice().reverse()) {
          const tr = document.createElement('tr');
          addCell(tr, fmt(m.created_at));
          addCell(tr, m.author_name || '', m.is_admin ? 'color:var(--cyan);font-weight:800' : 'font-weight:700');
          addCell(tr, m.is_admin ? '👑 Admin' : (m.plan_badge || 'Trial'));
          addCell(tr, m.message || '', 'white-space:normal;min-width:220px;');
          const tdAct = document.createElement('td');
          tdAct.className = 'row';
          const bPin = document.createElement('button');
          bPin.className = 'warn';
          bPin.dataset.chatPin = m.id;
          bPin.textContent = '📌 Fixează';
          const bDel = document.createElement('button');
          bDel.className = 'danger';
          bDel.dataset.chatDel = m.id;
          bDel.textContent = '🗑️';
          tdAct.append(bPin, bDel);
          tr.appendChild(tdAct);
          tbChat.appendChild(tr);
        }
      }
    } catch {}
  } catch (e) {
    alert(e.message);
  }
}

document.getElementById('btn-login').onclick = refresh;
document.getElementById('acc-search').oninput = (e) => renderAccounts(e.target.value);
document.getElementById('btn-gen-codes').onclick = async () => {
  const count = Number(document.getElementById('gen-count').value || 5);
  const days = Number(document.getElementById('gen-days').value || 30);
  const plan = document.getElementById('gen-plan').value || 'family';
  await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'generate_codes', count, days, plan }) });
  refresh();
};

document.getElementById('btn-admin-chat-send').onclick = async () => {
  const inp = document.getElementById('admin-chat-msg');
  const message = (inp.value || '').trim();
  if (!message) return;
  await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'send', message }) });
  inp.value = '';
  refresh();
};
document.getElementById('btn-admin-chat-pin').onclick = async () => {
  const inp = document.getElementById('admin-chat-msg');
  const message = (inp.value || '').trim();
  if (!message) return;
  await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'pin_text', message }) });
  inp.value = '';
  refresh();
};
document.getElementById('btn-admin-chat-unpin').onclick = async () => {
  await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'unpin' }) });
  refresh();
};

document.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.dataset.approve) {
    await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'approve_payment', payment_id: t.dataset.approve, plan: t.dataset.plan || 'family', days: 30 }) });
    refresh();
  } else if (t.dataset.reject) {
    await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'reject_payment', payment_id: t.dataset.reject }) });
    refresh();
  } else if (t.dataset.act && t.dataset.acc) {
    const act = t.dataset.act;
    const accId = t.dataset.acc;
    if (act === 'solo_30') {
      await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'extend', account_id: accId, plan: 'solo', days: 30 }) });
    } else if (act === 'family_30') {
      await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'extend', account_id: accId, plan: 'family', days: 30 }) });
    } else if (act === 'trial_24h') {
      await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'extend_trial_24h', account_id: accId }) });
    } else if (act === 'ban' || act === 'unban') {
      await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'set_status', account_id: accId, status: act === 'ban' ? 'banned' : 'active' }) });
    }
    refresh();
  } else if (t.dataset.repOk) {
    await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'resolve_report', report_id: t.dataset.repOk, mode: 'resolve' }) });
    refresh();
  } else if (t.dataset.repDel) {
    await api('/api/admin/licenses', { method: 'POST', body: JSON.stringify({ action: 'resolve_report', report_id: t.dataset.repDel, mode: 'delete' }) });
    refresh();
  } else if (t.dataset.chatPin) {
    await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'pin', id: t.dataset.chatPin }) });
    refresh();
  } else if (t.dataset.chatDel) {
    await api('/api/chat', { method: 'POST', body: JSON.stringify({ action: 'delete', id: t.dataset.chatDel }) });
    refresh();
  }
});

if (saved) refresh();
