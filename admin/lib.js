/**
 * admin/lib.js — wspólna biblioteka panelu admina (czysty JS, bez bundlera) i powłoka aplikacji.
 * Widoki rejestrują się przez Admin.register(id, { render(container, ctx) }). Patrz admin/contract.md.
 * BEZPIECZEŃSTWO: dane z serwera wstawiaj do DOM przez Admin.el(...) (textContent) albo Admin.esc(...) — nigdy surowym innerHTML.
 */
(function () {
  'use strict';

  const API = '/push-api';
  const Admin = (window.Admin = { views: {}, state: { tournaments: [], tid: null, user: null }, API });

  // ── pomocniki DOM ─────────────────────────────────────────────────────
  Admin.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  };

  /** el('div', { class:'card', onclick: fn, dataset:{id:1}, disabled:true }, 'tekst', node, [kolejne]) — dzieci jako tekst/Node/tablice. */
  Admin.el = function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) node.setAttribute(k, '');
      else node.setAttribute(k, String(v));
    }
    const add = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else node.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    children.forEach(add);
    return node;
  };

  Admin.clear = function (node) { while (node.firstChild) node.removeChild(node.firstChild); return node; };

  // ── komunikaty ────────────────────────────────────────────────────────
  Admin.toast = function (msg, kind) {
    let box = document.getElementById('toasts');
    if (!box) { box = Admin.el('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.appendChild(box); }
    const t = Admin.el('div', { class: 'toast ' + (kind === 'error' ? 'err' : 'ok'), role: 'status' }, msg);
    box.appendChild(t);
    setTimeout(() => t.remove(), kind === 'error' ? 7000 : 3500);
  };

  /** Tekst błędu: komunikat + lista szczegółów (np. niezgodności wyniku). */
  Admin.errorText = function (e) {
    if (!e) return 'Nieznany błąd';
    const d = Array.isArray(e.details) && e.details.length > 1 ? ' — ' + e.details.join('; ') : '';
    return (e.message || 'Błąd') + d;
  };

  Admin.fail = function (e) {
    console.error(e);
    Admin.toast(Admin.errorText(e), 'error');
  };

  // ── API ───────────────────────────────────────────────────────────────
  /** Admin.api('POST', '/admin/tournaments', body) → JSON; błąd HTTP → Error z .status, .code, .details; 401 → ekran logowania. */
  Admin.api = async function (method, path, body) {
    const res = await fetch(API + path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await res.json(); } catch (_) { /* brak ciała */ }
    if (!res.ok) {
      if (res.status === 401 && !path.startsWith('/admin/login')) Admin.showLogin();
      const err = new Error((json && json.error) || `Błąd ${res.status}`);
      err.status = res.status;
      err.code = json && json.code;
      err.details = json && json.details;
      throw err;
    }
    return json;
  };

  /** Blokuje przycisk na czas operacji asynchronicznej; błędy pokazuje jako toast. */
  Admin.busy = async function (button, fn) {
    if (button) button.disabled = true;
    try { return await fn(); } catch (e) { Admin.fail(e); return undefined; } finally { if (button) button.disabled = false; }
  };

  // ── okna modalne ──────────────────────────────────────────────────────
  /** Admin.modal({ title, body:Node, actions:[{ label, primary, danger, onClick }], wide }) → { close, el }. onClick może zwrócić false, by nie zamykać. */
  const modalStack = [];
  Admin.modal = function ({ title, body, actions = [], wide = false, onClose }) {
    const prevFocus = document.activeElement;
    const overlay = Admin.el('div', { class: 'overlay' });
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      modalStack.splice(modalStack.indexOf(overlay), 1);
      overlay.remove(); document.removeEventListener('keydown', onKey);
      if (prevFocus && prevFocus.focus) prevFocus.focus();
      if (onClose) onClose();
    };
    const onKey = (e) => { if (e.key === 'Escape' && modalStack[modalStack.length - 1] === overlay) close(); };   // Esc zamyka tylko okno na wierzchu
    const footer = Admin.el('div', { class: 'modal-actions' }, actions.map((a) => {
      const btn = Admin.el('button', { type: 'button', class: 'btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : '') }, a.label);
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try { const r = a.onClick ? await a.onClick(btn) : undefined; if (r !== false) close(); } catch (e) { Admin.fail(e); } finally { btn.disabled = false; }
      });
      return btn;
    }));
    const box = Admin.el('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Okno' },
      Admin.el('div', { class: 'modal-head' }, Admin.el('h3', null, title || ''), Admin.el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Zamknij', onclick: close }, '✕')),
      Admin.el('div', { class: 'modal-body' }, body),
      footer.childNodes.length ? footer : null);
    overlay.appendChild(box);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey);
    modalStack.push(overlay);
    document.body.appendChild(overlay);
    const first = box.querySelector('input, select, textarea, button.primary');
    if (first) first.focus();
    return { close, el: box };
  };

  Admin.confirm = function (message, { okLabel = 'Tak', danger = false } = {}) {
    return new Promise((resolve) => {
      let answered = false;
      Admin.modal({
        title: 'Potwierdź', body: Admin.el('p', null, message),
        onClose: () => { if (!answered) resolve(false); },          // X, Esc, kliknięcie w tło = anuluj
        actions: [
          { label: 'Anuluj', onClick: () => {} },
          { label: okLabel, primary: !danger, danger, onClick: () => { answered = true; resolve(true); } },
        ],
      });
    });
  };

  // ── formatowanie ──────────────────────────────────────────────────────
  Admin.fmtTime = (ts) => (ts ? String(ts).slice(11, 16) : '');
  Admin.fmtDate = (ts) => { const s = String(ts || '').slice(0, 10).split('-'); return s.length === 3 ? `${s[2]}.${s[1]}.${s[0]}` : ''; };
  const STAGES = { GROUP: 'Faza grupowa', R16: '1/8 finału', QF: 'Ćwierćfinał', SF: 'Półfinał', THIRD: 'Mecz o 3. miejsce', FINAL: 'Finał' };
  Admin.stageLabel = (s) => STAGES[s] || s;
  const STATES = { scheduled: '⏳ Zaplanowany', in_progress: '🟡 Trwa', awaiting_result: '✏️ Czeka na wynik', approved: '✅ Zatwierdzony' };
  Admin.stateLabel = (s) => STATES[s] || s;

  // ── rejestr widoków i nawigacja ───────────────────────────────────────
  const NAV = [
    ['home', 'Start'], ['teams', 'Drużyny'], ['groups', 'Grupy'], ['schedule', 'Terminarz'], ['knockout', 'Faza pucharowa'],
    ['tables', 'Tabele i strzelcy'], ['tournaments', 'Turnieje'], ['settings', 'Ustawienia'], ['users', 'Użytkownicy'],
  ];
  const NO_TOURNAMENT = new Set(['tournaments', 'users']);
  Admin.register = (id, view) => { Admin.views[id] = view; };
  Admin.tid = () => Admin.state.tid;
  Admin.current = 'home';

  Admin.navigate = (id) => { location.hash = '#/' + id; };
  Admin.refresh = () => renderView();

  function selectTournament(id) {
    Admin.state.tid = id || null;
    try { if (id) localStorage.setItem('admin.tid', String(id)); } catch (_) { /* tryb prywatny */ }
  }

  /** Wybiera turniej (z odświeżeniem listy i widoku): Admin.select(id). Lista turniejów jest pobierana ponownie. */
  Admin.select = async function (id) {
    selectTournament(id);
    await Admin.loadTournaments();
    await renderView();
  };

  Admin.loadTournaments = async function () {
    const list = await Admin.api('GET', '/admin/tournaments');
    Admin.state.tournaments = list;
    let saved = null;
    try { saved = Number(localStorage.getItem('admin.tid')) || null; } catch (_) { /* brak localStorage */ }
    const keep = list.find((t) => t.id === (Admin.state.tid || saved));
    const active = list.find((t) => t.status === 'ACTIVE');
    selectTournament((keep || active || list[0] || {}).id);
    renderChrome();
  };

  // ── logowanie ─────────────────────────────────────────────────────────
  Admin.showLogin = function () {
    Admin.state.user = null;
    const app = document.getElementById('app');
    const shell = document.getElementById('shell');
    if (shell) shell.hidden = true;
    app.hidden = false;
    Admin.clear(app);
    const err = Admin.el('p', { class: 'error', role: 'alert' });
    const login = Admin.el('input', { name: 'login', type: 'text', autocomplete: 'username', required: true, autofocus: true });
    const pass = Admin.el('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true });
    const btn = Admin.el('button', { type: 'submit', class: 'btn primary' }, 'Zaloguj');
    const form = Admin.el('form', { class: 'login card' },
      Admin.el('h1', null, 'Panel turnieju'),
      Admin.el('label', { class: 'field' }, Admin.el('span', null, 'Login'), login),
      Admin.el('label', { class: 'field' }, Admin.el('span', null, 'Hasło'), pass),
      err, btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      btn.disabled = true;
      try {
        const r = await Admin.api('POST', '/admin/login', { login: login.value.trim(), password: pass.value });
        Admin.state.user = r.user;
        await bootShell();
      } catch (ex) { err.textContent = ex.message; pass.value = ''; } finally { btn.disabled = false; }
    });
    app.appendChild(form);
  };

  Admin.logout = async function () {
    try { await Admin.api('POST', '/admin/logout', {}); } catch (_) { /* i tak wylogowujemy lokalnie */ }
    Admin.showLogin();
  };

  // ── menu: laptop (>= 900 px) = boczne menu ze wszystkimi pozycjami;
  //    telefon = dolny pasek z głównymi zakładkami + przycisk „Więcej” (rzadsze pozycje)
  const NAV_ICON = { home: '🏠', teams: '👥', groups: '🧩', schedule: '📅', knockout: '🏆', tables: '📊', tournaments: '🗂️', settings: '⚙️', users: '👤' };
  const NAV_SHORT = { home: 'Start', teams: 'Drużyny', schedule: 'Mecze', knockout: 'Puchar', tables: 'Tabele' };
  const NAV_MAIN = new Set(['home', 'teams', 'schedule', 'knockout', 'tables']);
  const BAR_LINK_STYLE = { flexDirection: 'column', justifyContent: 'center', gap: '2px', flex: '1 1 0', minWidth: '0', padding: '6px 2px', fontSize: '.7rem', lineHeight: '1.15', textAlign: 'center' };
  const wideMQ = window.matchMedia ? window.matchMedia('(min-width: 900px)') : null;
  const isWide = () => (wideMQ ? wideMQ.matches : true);

  /** mode: 'side' (boczne menu), 'bar' (dolny pasek, krótka etykieta), 'menu' (pozycja w „Więcej”). */
  function navItem(id, label, mode) {
    const active = id === Admin.current;
    const bar = mode === 'bar';
    const icon = Admin.el('span', { class: 'nav-icon', 'aria-hidden': 'true' }, NAV_ICON[id] || '');
    const name = Admin.el('span', { class: 'nav-label' }, bar ? (NAV_SHORT[id] || label) : label);
    const a = Admin.el('a', {
      href: '#/' + id,
      class: active ? 'active' : null,
      'aria-current': active ? 'page' : null,
      'aria-label': label,
    }, icon, bar ? null : ' ', name);
    if (bar) {
      Object.assign(a.style, BAR_LINK_STYLE);
      Object.assign(name.style, { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' });
    }
    if (mode === 'menu') a.addEventListener('click', () => setMoreOpen(false));
    return a;
  }

  function setMoreOpen(open) {
    const nav = document.getElementById('nav');
    const btn = nav && nav.querySelector('.nav-more');
    const menu = nav && nav.querySelector('.nav-more-menu');
    if (!btn || !menu) return;
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  // zamknięcie „Więcej”: klik poza menu oraz Esc (gdy nie ma otwartego okna modalnego)
  document.addEventListener('click', (e) => {
    const nav = document.getElementById('nav');
    const menu = nav && nav.querySelector('.nav-more-menu');
    if (menu && !menu.hidden && !nav.contains(e.target)) setMoreOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('.overlay')) return;
    const nav = document.getElementById('nav');
    const btn = nav && nav.querySelector('.nav-more');
    const menu = nav && nav.querySelector('.nav-more-menu');
    if (menu && !menu.hidden) { setMoreOpen(false); if (btn) btn.focus(); }
  });
  if (wideMQ) {
    const onLayout = () => renderChrome();
    if (wideMQ.addEventListener) wideMQ.addEventListener('change', onLayout);
    else wideMQ.addListener(onLayout);
  }

  // ── powłoka ───────────────────────────────────────────────────────────
  function renderChrome() {
    const nav = document.getElementById('nav');
    Admin.clear(nav);
    if (isWide()) {
      for (const [id, label] of NAV) nav.appendChild(navItem(id, label, 'side'));
    } else {
      for (const [id, label] of NAV) if (NAV_MAIN.has(id)) nav.appendChild(navItem(id, label, 'bar'));
      const rest = NAV.filter(([id]) => !NAV_MAIN.has(id));
      const restActive = rest.some(([id]) => id === Admin.current);
      const menu = Admin.el('div', { class: 'nav-more-menu', id: 'nav-more-menu', hidden: true },
        rest.map(([id, label]) => navItem(id, label, 'menu')));
      const btn = Admin.el('button', {
        type: 'button', class: 'nav-more', 'aria-expanded': 'false', 'aria-haspopup': 'true', 'aria-controls': 'nav-more-menu',
        onclick: () => setMoreOpen(menu.hidden),
      }, Admin.el('span', { class: 'nav-icon', 'aria-hidden': 'true' }, '⋯'), Admin.el('span', { class: 'nav-label' }, 'Więcej'));
      Object.assign(btn.style, BAR_LINK_STYLE);
      if (restActive) Object.assign(btn.style, { background: 'var(--accent)', color: 'var(--accent-text)' });
      nav.appendChild(btn);
      nav.appendChild(menu);
    }
    const sel = document.getElementById('tournament-select');
    Admin.clear(sel);
    if (Admin.state.tournaments.length === 0) sel.appendChild(Admin.el('option', { value: '' }, 'Brak turnieju'));
    for (const t of Admin.state.tournaments) {
      const st = { DRAFT: 'szkic', ACTIVE: 'aktywny', ARCHIVED: 'archiwum' }[t.status] || t.status;
      sel.appendChild(Admin.el('option', { value: t.id, selected: t.id === Admin.state.tid }, `${t.year} — ${t.name} (${st})`));
    }
    document.getElementById('whoami').textContent = Admin.state.user ? Admin.state.user.login : '';
  }

  async function renderView() {
    const id = NAV.some(([n]) => n === currentFromHash()) ? currentFromHash() : 'home';
    Admin.current = id;
    renderChrome();
    const main = document.getElementById('main');
    Admin.clear(main);
    const view = Admin.views[id];
    const title = (NAV.find(([n]) => n === id) || [])[1] || '';
    main.appendChild(Admin.el('h2', { class: 'view-title' }, title));
    if (!view) { main.appendChild(Admin.el('p', { class: 'muted' }, 'Ten ekran nie jest jeszcze dostępny.')); return; }
    const holder = Admin.el('div', { class: 'view' });
    main.appendChild(holder);
    try {
      const tid = Admin.state.tid;
      if (!tid && !NO_TOURNAMENT.has(id)) {
        holder.appendChild(Admin.el('div', { class: 'card' }, Admin.el('p', null, 'Nie ma jeszcze żadnego turnieju. '),
          Admin.el('a', { class: 'btn primary', href: '#/tournaments' }, 'Utwórz turniej')));
        return;
      }
      const detail = tid ? await Admin.api('GET', `/admin/tournaments/${tid}`) : null;
      const ctx = { tid, tournament: detail && detail.tournament, checklist: detail && detail.checklist,
        readOnly: !!detail && detail.tournament.status === 'ARCHIVED', refresh: Admin.refresh };
      await view.render(holder, ctx);
    } catch (e) {
      if (e.status !== 401) { Admin.clear(holder); holder.appendChild(Admin.el('p', { class: 'error' }, Admin.errorText(e))); }
    }
  }

  function currentFromHash() {
    return (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'home';
  }

  async function bootShell() {
    document.getElementById('app').hidden = true;
    document.getElementById('shell').hidden = false;
    await Admin.loadTournaments();
    await renderView();
  }

  Admin.start = async function () {
    document.getElementById('tournament-select').addEventListener('change', (e) => { selectTournament(Number(e.target.value) || null); renderView(); });
    document.getElementById('logout').addEventListener('click', () => Admin.logout());
    window.addEventListener('hashchange', renderView);
    try {
      const me = await Admin.api('GET', '/admin/me');
      Admin.state.user = me.user;
      await bootShell();
    } catch (e) {
      if (e.status === 401) Admin.showLogin(); else { document.getElementById('app').textContent = 'Nie można połączyć się z serwerem.'; }
    }
  };

  document.addEventListener('DOMContentLoaded', () => { Admin.start(); });
})();
