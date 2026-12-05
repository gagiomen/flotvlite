const CHAT_POLL_MS = 3500;
const CHAT_MAX_LEN = 300;

const chatState = {
  messages: [],
  pinned: null,
  adminKey: sessionStorage.getItem('flolite_admin_key') || '',
  isAdmin: false,
  sectionVisible: false,
  drawerOpen: false,
  pollTimer: null,
  sending: false,
  lastSig: '',
  lastCooldownUntil: 0,
};

const els = {
  section: document.getElementById('comunitate'),
  fab: document.getElementById('chat-fab'),
  drawer: document.getElementById('chat-drawer'),
  drawerClose: document.getElementById('chat-drawer-close'),
  drawerExpand: document.getElementById('chat-drawer-expand'),

  adminToggleBtn: document.getElementById('chat-admin-toggle-btn'),
  adminBar: document.getElementById('chat-admin-bar'),
  adminKeyInp: document.getElementById('chat-admin-key-inp'),
  adminLoginBtn: document.getElementById('chat-admin-login-btn'),
  adminLogoutBtn: document.getElementById('chat-admin-logout-btn'),
  adminStatus: document.getElementById('chat-admin-status'),

  pinnedMain: document.getElementById('chat-pinned-main'),
  pinnedMainText: document.getElementById('chat-pinned-main-text'),
  unpinMainBtn: document.getElementById('chat-unpin-main-btn'),
  pinnedDrawer: document.getElementById('chat-pinned-drawer'),
  pinnedDrawerText: document.getElementById('chat-pinned-drawer-text'),

  feedMain: document.getElementById('chat-messages-main'),
  feedDrawer: document.getElementById('chat-messages-drawer'),

  formMain: document.getElementById('chat-form-main'),
  identLabelMain: document.getElementById('chat-ident-label-main'),
  nickMain: document.getElementById('chat-nick-main'),
  inputMain: document.getElementById('chat-input-main'),
  sendMain: document.getElementById('chat-send-main'),
  feedbackMain: document.getElementById('chat-feedback-main'),
  countMain: document.getElementById('chat-count-main'),

  formDrawer: document.getElementById('chat-form-drawer'),
  identLabelDrawer: document.getElementById('chat-ident-label-drawer'),
  nickDrawer: document.getElementById('chat-nick-drawer'),
  inputDrawer: document.getElementById('chat-input-drawer'),
  sendDrawer: document.getElementById('chat-send-drawer'),
  feedbackDrawer: document.getElementById('chat-feedback-drawer'),
  countDrawer: document.getElementById('chat-count-drawer'),
};

function fmtChatTime(ms) {
  if (!ms) return '';
  const d = new Date(Number(ms));
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const timeStr = d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return timeStr;
  return `${d.toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' })} ${timeStr}`;
}

function getAuthSessionInfo() {
  const token = localStorage.getItem('flolite_session_token') || '';
  const code = localStorage.getItem('flolite_account_code') || '';
  const ident = localStorage.getItem('flolite_account_ident') || '';
  const plan = (localStorage.getItem('flolite_account_plan') || 'trial').toLowerCase();
  const status = (localStorage.getItem('flolite_account_status') || 'trial').toLowerCase();

  let badge = 'Trial';
  if (status === 'active') {
    if (plan === 'solo') badge = 'Solo';
    else if (plan === 'family' || plan === 'founding') badge = 'Family';
  }
  return { token, code, ident, badge };
}

function updateIdentityUI() {
  const savedNick = localStorage.getItem('flolite_chat_nick') || '';
  if (els.nickMain && !els.nickMain.value && savedNick) els.nickMain.value = savedNick;
  if (els.nickDrawer && !els.nickDrawer.value && savedNick) els.nickDrawer.value = savedNick;

  if (chatState.isAdmin) {
    if (els.identLabelMain) els.identLabelMain.textContent = 'Postezi ca: 👑 Fondator / Admin';
    if (els.identLabelDrawer) els.identLabelDrawer.textContent = '👑 Fondator / Admin';
    if (els.nickMain) els.nickMain.placeholder = 'Nume afișat (opțional)';
    if (els.nickDrawer) els.nickDrawer.placeholder = 'Nume (opțional)';
    return;
  }

  const auth = getAuthSessionInfo();
  if (auth.token && auth.code) {
    const label = `Cont #${auth.code} (${auth.badge})`;
    if (els.identLabelMain) els.identLabelMain.textContent = `Postezi ca: ${label}`;
    if (els.identLabelDrawer) els.identLabelDrawer.textContent = label;
    if (els.nickMain) els.nickMain.placeholder = 'Nickname opțional (ex: Alex)';
    if (els.nickDrawer) els.nickDrawer.placeholder = 'Nickname opțional';
  } else {
    if (els.identLabelMain) els.identLabelMain.textContent = 'Vizitator (Trial) — alege un nickname scurt:';
    if (els.identLabelDrawer) els.identLabelDrawer.textContent = 'Vizitator (Trial)';
    if (els.nickMain) els.nickMain.placeholder = 'Nickname scurt (ex: Alex)';
    if (els.nickDrawer) els.nickDrawer.placeholder = 'Nickname...';
  }
}

function setFeedback(text, isError = false) {
  [els.feedbackMain, els.feedbackDrawer].forEach((el) => {
    if (!el) return;
    el.textContent = text;
    el.style.color = isError ? '#fca5a5' : 'var(--muted)';
  });
}

function isNearBottom(container) {
  if (!container) return true;
  return container.scrollHeight - container.scrollTop - container.clientHeight < 64;
}

function buildMessageElement(msg) {
  const card = document.createElement('div');
  card.className = `chat-msg${msg.is_admin ? ' admin-msg' : ''}`;

  const head = document.createElement('div');
  head.className = 'chat-msg-head';

  const authorWrap = document.createElement('div');
  authorWrap.className = 'chat-author-wrap';

  const authorEl = document.createElement('span');
  authorEl.className = 'chat-author';
  authorEl.textContent = msg.author_name || 'Utilizator';
  authorWrap.appendChild(authorEl);

  const badgeEl = document.createElement('span');
  if (msg.is_admin) {
    badgeEl.className = 'chat-badge admin';
    badgeEl.textContent = '👑 Fondator / Admin';
  } else {
    const b = String(msg.plan_badge || 'Trial').toLowerCase();
    const cls = b === 'family' ? 'family' : b === 'solo' ? 'solo' : 'trial';
    badgeEl.className = `chat-badge ${cls}`;
    badgeEl.textContent = b === 'family' ? 'Family' : b === 'solo' ? 'Solo' : 'Trial';
  }
  authorWrap.appendChild(badgeEl);

  const rightWrap = document.createElement('div');
  rightWrap.className = 'chat-time-actions';

  const timeEl = document.createElement('span');
  timeEl.className = 'chat-time';
  timeEl.textContent = fmtChatTime(msg.created_at);
  rightWrap.appendChild(timeEl);

  if (chatState.isAdmin) {
    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'chat-mod-btn';
    pinBtn.title = 'Fixează sus ca anunț';
    pinBtn.textContent = '📌';
    pinBtn.addEventListener('click', () => adminChatAction('pin', msg.id));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'chat-mod-btn';
    delBtn.title = 'Șterge mesajul';
    delBtn.textContent = '🗑️';
    delBtn.addEventListener('click', () => adminChatAction('delete', msg.id));

    rightWrap.append(pinBtn, delBtn);
  }

  head.append(authorWrap, rightWrap);

  const textEl = document.createElement('div');
  textEl.className = 'chat-text';
  textEl.textContent = msg.message || '';

  card.append(head, textEl);
  return card;
}

function renderFeedInto(containerEl, messages, forceScrollBottom = false) {
  if (!containerEl) return;
  const shouldStick = forceScrollBottom || isNearBottom(containerEl);
  containerEl.innerHTML = '';

  if (!messages.length) {
    const empty = document.createElement('div');
    empty.className = 'chat-empty';
    empty.textContent = 'Fii primul care scrie în comunitate! Recomandări de filme, canale sau întrebări pentru fondator.';
    containerEl.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  messages.forEach((m) => frag.appendChild(buildMessageElement(m)));
  containerEl.appendChild(frag);

  if (shouldStick) {
    containerEl.scrollTop = containerEl.scrollHeight;
  }
}

function renderChat(forceScrollBottom = false) {
  if (chatState.pinned && chatState.pinned.message) {
    els.pinnedMain?.classList.remove('hidden');
    els.pinnedDrawer?.classList.remove('hidden');
    if (els.pinnedMainText) els.pinnedMainText.textContent = chatState.pinned.message;
    if (els.pinnedDrawerText) els.pinnedDrawerText.textContent = chatState.pinned.message;
    if (els.unpinMainBtn) els.unpinMainBtn.classList.toggle('hidden', !chatState.isAdmin);
  } else {
    els.pinnedMain?.classList.add('hidden');
    els.pinnedDrawer?.classList.add('hidden');
  }

  renderFeedInto(els.feedMain, chatState.messages, forceScrollBottom);
  renderFeedInto(els.feedDrawer, chatState.messages, forceScrollBottom);
  updateIdentityUI();
}

async function fetchChatMessages(forceScrollBottom = false) {
  try {
    const headers = {};
    if (chatState.adminKey) {
      headers['X-Admin-Key'] = chatState.adminKey;
    }
    const res = await fetch('/api/chat', { headers });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('application/json')) return;
    const data = await res.json();
    if (!data || !data.ok) return;

    chatState.isAdmin = Boolean(data.is_admin);
    const nextMessages = Array.isArray(data.messages) ? data.messages : [];
    const nextPinned = data.pinned || null;

    const sig = JSON.stringify({
      admin: chatState.isAdmin,
      pinned: nextPinned ? nextPinned.id + ':' + nextPinned.message : '',
      last: nextMessages.length ? `${nextMessages.length}:${nextMessages[nextMessages.length - 1].id}` : '0',
    });

    if (sig !== chatState.lastSig || forceScrollBottom) {
      chatState.lastSig = sig;
      chatState.messages = nextMessages;
      chatState.pinned = nextPinned;
      renderChat(forceScrollBottom);
    }
    syncAdminBarUI();
  } catch {
    // Silent background retry on next poll
  }
}

function shouldPollChat() {
  return document.visibilityState === 'visible' && (chatState.sectionVisible || chatState.drawerOpen);
}

function syncPollingState() {
  if (shouldPollChat()) {
    if (!chatState.pollTimer) {
      fetchChatMessages(false);
      chatState.pollTimer = setInterval(() => {
        if (shouldPollChat()) fetchChatMessages(false);
      }, CHAT_POLL_MS);
    }
  } else if (chatState.pollTimer) {
    clearInterval(chatState.pollTimer);
    chatState.pollTimer = null;
  }
}

async function sendChatMessage(inputEl, nickEl, sendBtn) {
  if (chatState.sending) return;
  const now = Date.now();
  if (!chatState.isAdmin && now < chatState.lastCooldownUntil) {
    const sec = Math.max(1, Math.ceil((chatState.lastCooldownUntil - now) / 1000));
    setFeedback(`Așteaptă ${sec}s între mesaje.`, true);
    return;
  }

  const msg = (inputEl?.value || '').trim();
  if (!msg) return;
  if (msg.length > CHAT_MAX_LEN) {
    setFeedback(`Maxim ${CHAT_MAX_LEN} de caractere.`, true);
    return;
  }

  const nick = (nickEl?.value || '').trim();
  const auth = getAuthSessionInfo();
  if (!chatState.isAdmin && !auth.token && nick.length < 2) {
    setFeedback('Introdu un nickname scurt (minim 2 caractere) sau intră în contul #FLO.', true);
    nickEl?.focus();
    return;
  }

  if (nick) {
    localStorage.setItem('flolite_chat_nick', nick);
    if (els.nickMain && els.nickMain !== nickEl) els.nickMain.value = nick;
    if (els.nickDrawer && els.nickDrawer !== nickEl) els.nickDrawer.value = nick;
  }

  chatState.sending = true;
  if (sendBtn) sendBtn.disabled = true;

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (chatState.isAdmin && chatState.adminKey) {
      headers['X-Admin-Key'] = chatState.adminKey;
    } else if (auth.token) {
      headers.Authorization = `Bearer ${auth.token}`;
    }

    const res = await fetch('/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'send',
        message: msg,
        nickname: nick,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data && data.ok) {
      if (inputEl) inputEl.value = '';
      updateCharCount(els.inputMain, els.countMain);
      updateCharCount(els.inputDrawer, els.countDrawer);
      chatState.lastCooldownUntil = Date.now() + 3000;
      setFeedback('Mesaj trimis!', false);
      setTimeout(() => setFeedback('Anti-spam activ (1 mesaj la 3 secunde)', false), 2200);
      await fetchChatMessages(true);
    } else {
      setFeedback((data && data.error) || 'Nu s-a putut trimite mesajul.', true);
    }
  } catch {
    setFeedback('Eroare de conexiune.', true);
  }

  chatState.sending = false;
  if (sendBtn) sendBtn.disabled = false;
}

async function adminChatAction(action, id = '') {
  if (!chatState.adminKey) return;
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Key': chatState.adminKey,
      },
      body: JSON.stringify({ action, id }),
    });
    if (res.ok) {
      chatState.lastSig = '';
      await fetchChatMessages(false);
    }
  } catch {}
}

function syncAdminBarUI() {
  if (!els.adminStatus || !els.adminLogoutBtn || !els.adminLoginBtn || !els.adminKeyInp) return;
  if (chatState.isAdmin) {
    els.adminStatus.textContent = 'Mod 👑 Fondator / Admin activ';
    els.adminStatus.style.color = '#86efac';
    els.adminKeyInp.classList.add('hidden');
    els.adminLoginBtn.classList.add('hidden');
    els.adminLogoutBtn.classList.remove('hidden');
    if (els.adminToggleBtn) els.adminToggleBtn.textContent = '👑 Admin (Activ)';
  } else {
    els.adminStatus.textContent = '';
    els.adminKeyInp.classList.remove('hidden');
    els.adminLoginBtn.classList.remove('hidden');
    els.adminLogoutBtn.classList.add('hidden');
    if (els.adminToggleBtn) els.adminToggleBtn.textContent = '👑 Admin';
  }
}

function updateCharCount(inputEl, countEl) {
  if (!inputEl || !countEl) return;
  const len = inputEl.value.length;
  countEl.textContent = `${len} / ${CHAT_MAX_LEN}`;
}

function toggleDrawer(open) {
  chatState.drawerOpen = open;
  els.drawer?.classList.toggle('hidden', !open);
  syncPollingState();
  if (open) {
    fetchChatMessages(true);
    els.inputDrawer?.focus();
  }
}

/* Event Bindings */
els.fab?.addEventListener('click', () => toggleDrawer(!chatState.drawerOpen));
els.drawerClose?.addEventListener('click', () => toggleDrawer(false));
els.drawerExpand?.addEventListener('click', () => toggleDrawer(false));

els.formMain?.addEventListener('submit', (e) => {
  e.preventDefault();
  sendChatMessage(els.inputMain, els.nickMain, els.sendMain);
});
els.formDrawer?.addEventListener('submit', (e) => {
  e.preventDefault();
  sendChatMessage(els.inputDrawer, els.nickDrawer, els.sendDrawer);
});

els.inputMain?.addEventListener('input', () => updateCharCount(els.inputMain, els.countMain));
els.inputDrawer?.addEventListener('input', () => updateCharCount(els.inputDrawer, els.countDrawer));

els.nickMain?.addEventListener('input', () => {
  if (els.nickDrawer) els.nickDrawer.value = els.nickMain.value;
});
els.nickDrawer?.addEventListener('input', () => {
  if (els.nickMain) els.nickMain.value = els.nickDrawer.value;
});

els.adminToggleBtn?.addEventListener('click', () => {
  els.adminBar?.classList.toggle('hidden');
  syncAdminBarUI();
});

els.adminLoginBtn?.addEventListener('click', async () => {
  const key = (els.adminKeyInp?.value || '').trim();
  if (!key) return;
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key },
      body: JSON.stringify({ action: 'auth_check' }),
    });
    if (res.ok) {
      chatState.adminKey = key;
      chatState.isAdmin = true;
      sessionStorage.setItem('flolite_admin_key', key);
      chatState.lastSig = '';
      syncAdminBarUI();
      await fetchChatMessages(false);
    } else if (els.adminStatus) {
      els.adminStatus.textContent = 'Cheie invalidă.';
      els.adminStatus.style.color = '#fca5a5';
    }
  } catch {}
});

els.adminLogoutBtn?.addEventListener('click', () => {
  chatState.adminKey = '';
  chatState.isAdmin = false;
  sessionStorage.removeItem('flolite_admin_key');
  if (els.adminKeyInp) els.adminKeyInp.value = '';
  chatState.lastSig = '';
  syncAdminBarUI();
  renderChat(false);
});

els.unpinMainBtn?.addEventListener('click', () => adminChatAction('unpin'));

window.addEventListener('flolite:auth-changed', () => {
  updateIdentityUI();
});

document.addEventListener('visibilitychange', () => {
  syncPollingState();
});

if ('IntersectionObserver' in window && els.section) {
  const observer = new IntersectionObserver(
    (entries) => {
      chatState.sectionVisible = entries.some((entry) => entry.isIntersecting);
      syncPollingState();
    },
    { threshold: 0.05 }
  );
  observer.observe(els.section);
} else {
  chatState.sectionVisible = true;
  syncPollingState();
}

updateIdentityUI();
syncAdminBarUI();
fetchChatMessages(true);
