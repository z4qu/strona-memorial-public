/**
 * nav.js — wspólna nawigacja dla wszystkich podstron
 * Wstrzykuje HTML menu oraz modalne okna (kalendarz, PWA).
 * Zawiera wszystkie funkcje związane z nawigacją.
 */
(function () {
  'use strict';

  // ── Wykrywanie bieżącej strony ───────────────────────────────────
  const path = window.location.pathname;
  const isHome = path === '/' || path === '' || path.endsWith('index.html') || path.includes('o-memoriale');
  const isArchive2026 = path === '/memorial-2026' || path === '/memorial-2026/';
  // Strona edycji: /memorial-<rok> (jedna strona-szablon dla każdej edycji; 2026 to archiwum)
  const pageYearMatch = path.match(/^\/memorial-(\d{4})\/?$/);
  const pageYear = pageYearMatch ? Number(pageYearMatch[1]) : null;
  const isEditionPage = pageYear !== null && pageYear !== 2026;
  const hasActiveNotifications = false;

  // ── Bieżąca edycja (dane z /push-api/t/state i /push-api/t/archive) ─
  // Błąd lub brak danych = brak edycji (linki się ukrywają, reszta nawigacji działa).
  const EDITIONS_STATE_URL   = '/push-api/t/state';
  const EDITIONS_ARCHIVE_URL = '/push-api/t/archive';
  const EDITIONS_CACHE_KEY   = 'memorial-editions-v1';
  const EDITIONS_CACHE_TTL   = 5 * 60 * 1000;
  // Awaryjna karta 2026 (archiwum) — gdy API nie zwróci tej edycji
  const FALLBACK_EDITION_2026 = { year: 2026, name: 'I Memoriał', eventDate: '2026-06-28', isActive: false };
  let editionsPromise = null;

  function parseEdition(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const year = Number(obj.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
    return {
      year: year,
      name: String(obj.name || '').slice(0, 120),
      eventDate: typeof obj.eventDate === 'string' ? obj.eventDate.slice(0, 32) : '',
    };
  }

  // 404 = brak wpisu (np. brak aktywnego turnieju); inny błąd HTTP rzuca wyjątek
  function getEditionJson(url) {
    return fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function readEditionsCache() {
    try {
      const c = JSON.parse(sessionStorage.getItem(EDITIONS_CACHE_KEY) || 'null');
      if (!c || typeof c.ts !== 'number' || Date.now() - c.ts > EDITIONS_CACHE_TTL) return null;
      if (!c.data || !Array.isArray(c.data.archive)) return null;
      return c.data;
    } catch (e) { return null; }
  }

  function writeEditionsCache(data) {
    try { sessionStorage.setItem(EDITIONS_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: data })); } catch (e) { /* prywatne okno */ }
  }

  function loadEditionsFromApi() {
    const stateP = getEditionJson(EDITIONS_STATE_URL).then(function (body) {
      return body && body.tournament ? parseEdition(body.tournament) : null;
    });
    const archiveP = getEditionJson(EDITIONS_ARCHIVE_URL).then(function (body) {
      const list = body && Array.isArray(body.editions) ? body.editions : [];
      return list.map(parseEdition).filter(Boolean);
    });
    return Promise.all([
      stateP.catch(function () { return undefined; }),
      archiveP.catch(function () { return undefined; }),
    ]).then(function (res) {
      // complete = obie odpowiedzi doszły (404 liczy się jako odpowiedź); niekompletnego wyniku nie cachujemy
      const complete = res[0] !== undefined && res[1] !== undefined;
      return { complete: complete, data: { active: res[0] || null, archive: res[1] || [] } };
    });
  }

  // Jedno pobranie na załadowanie strony; sessionStorage na ~5 min
  function loadEditions() {
    if (!editionsPromise) {
      const cached = readEditionsCache();
      editionsPromise = cached
        ? Promise.resolve(cached)
        : loadEditionsFromApi().then(function (res) {
            if (res.complete) writeEditionsCache(res.data);
            return res.data;
          }).catch(function () { return { active: null, archive: [] }; });
    }
    return editionsPromise;
  }

  // Lista edycji: aktywna + zarchiwizowane, bez duplikatów, malejąco po roku
  function editionList(data) {
    const seen = {};
    const all = (data.active ? [data.active] : []).concat(data.archive);
    const list = [];
    all.forEach(function (ed) {
      if (seen[ed.year]) return;
      seen[ed.year] = true;
      list.push(Object.assign({}, ed, { isActive: !!data.active && data.active.year === ed.year }));
    });
    return list.sort(function (a, b) { return b.year - a.year; });
  }

  // Bieżąca edycja: aktywna; gdy brak — najnowsza zarchiwizowana; null = brak edycji
  function currentEdition(data) {
    if (!data) return null;
    if (data.active) return data.active;
    const list = editionList(data);
    return list.length ? list[0] : null;
  }

  window.memorialEditions = { load: loadEditions, current: currentEdition, list: editionList };

  function applyCurrentEditionLinks(cur) {
    const center = document.querySelector('[data-current-edition="center"]');
    if (center) {
      if (cur) {
        center.href = '/memorial-' + cur.year;
        center.textContent = '⚽ Edycja ' + cur.year;
        center.style.display = '';
      } else {
        center.style.display = 'none';
      }
    }
    const mobile = document.querySelector('[data-current-edition="mobile"]');
    if (mobile) {
      const a = mobile.querySelector('a');
      if (cur && a) {
        a.href = '/memorial-' + cur.year;
        a.textContent = '⚽ Edycja ' + cur.year;
        mobile.style.display = '';
      } else {
        mobile.style.display = 'none';
      }
    }
  }

  function loadCurrentEditionLinks() {
    loadEditions().then(function (data) { applyCurrentEditionLinks(currentEdition(data)); });
  }

  function formatEventDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(iso || '')) return '';
    const d = new Date(iso.slice(0, 10) + 'T12:00:00');
    return isNaN(d) ? '' : d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function buildEditionCard(ed) {
    const isCurrentPage = pageYear === ed.year;
    const a = document.createElement('a');
    a.className = 'edition-card' + (ed.isActive ? ' edition-card-current' : '') + (isCurrentPage ? ' active' : '');
    a.href = '/memorial-' + ed.year;

    const icon = document.createElement('span');
    icon.className = 'edition-card-icon';
    icon.textContent = ed.isActive ? '⚽' : '🏆';

    const copy = document.createElement('span');
    copy.className = 'edition-card-copy';
    const strong = document.createElement('strong');
    strong.textContent = (ed.name || 'Memoriał') + ' · ' + ed.year;
    const small = document.createElement('small');
    small.textContent = ed.isActive
      ? 'Edycja bieżąca'
      : [formatEventDate(ed.eventDate), 'edycja zakończona'].filter(Boolean).join(' · ');
    copy.appendChild(strong);
    copy.appendChild(small);

    const action = document.createElement('span');
    action.className = 'edition-card-action';
    action.textContent = isCurrentPage ? 'Oglądasz' : 'Zobacz →';

    a.appendChild(icon);
    a.appendChild(copy);
    a.appendChild(action);
    return a;
  }

  function renderEditionsModal(data) {
    const box = document.getElementById('editions-list');
    if (!box) return;
    const list = editionList(data || { active: null, archive: [] });
    if (!list.some(function (e) { return e.year === 2026; })) {
      list.push(Object.assign({}, FALLBACK_EDITION_2026));
      list.sort(function (a, b) { return b.year - a.year; });
    }
    box.textContent = '';
    list.forEach(function (ed) { box.appendChild(buildEditionCard(ed)); });
  }

  // Od razu pokazuje listę awaryjną, potem dociąga dane z API
  function refreshEditionsModal() {
    renderEditionsModal(null);
    loadEditions().then(renderEditionsModal);
  }

  // Czy aplikacja działa jako zainstalowane PWA (standalone)
  const isPwa = window.matchMedia('(display-mode: standalone)').matches
             || window.navigator.standalone === true;
  // Czy urządzenie iOS
  const isIosDevice = /iPhone|iPad|iPod/i.test(navigator.userAgent);

  // ── Budowanie HTML nawigacji ─────────────────────────────────────
  function buildNavHTML() {
    const memorialLink = isHome
      ? `<span class="nav-center-link active" style="cursor:default">🏠 Memoriał</span>`
      : `<a href="/" class="nav-center-link">🏠 Memoriał</a>`;
    // Link do bieżącej edycji wypełnia loadCurrentEditionLinks() (domyślnie ukryty)
    const nextEditionLink = isEditionPage
      ? `<span class="nav-center-link active" style="cursor:default">⚽ Edycja ${pageYear}</span>`
      : `<a href="/" class="nav-center-link" data-current-edition="center" style="display:none">⚽ Edycja</a>`;
    const editionsLink = `<a href="/historia-edycji" class="nav-center-link"
      onclick="openEditionsModal();return false;">🏆 Edycje</a>`;

    const homeSectionLinks = `
      <li><a href="/#o-memoriale" onclick="closeNav()">📖 O Memoriale</a></li>
      <li><a href="/#zapisy" onclick="closeNav()">📝 Zapisy</a></li>
      <li><a href="/#edycje" onclick="closeNav()">🏆 Edycje</a></li>
      <li><a href="/#organizatorzy" onclick="closeNav()">🤝 Organizatorzy i partnerzy</a></li>
      <li><a href="/#lokalizacja" onclick="closeNav()">📍 Lokalizacja</a></li>`;

    const archiveSectionLinks = `
      <li class="nav-desktop-only"><a href="#terminarz" onclick="closeNav()">📅 Terminarz</a></li>
      <li class="nav-mobile-only"><a href="#terminarz-a" onclick="closeNav()">📅 Terminarz A</a></li>
      <li class="nav-mobile-only"><a href="#terminarz-b" onclick="closeNav()">📅 Terminarz B</a></li>
      <li><a href="#tabele" onclick="closeNav()">📊 Tabele</a></li>
      <li><a href="#faza-pucharowa" onclick="closeNav()">🥊 Faza Pucharowa</a></li>
      <li><a href="#klasyfikacja" onclick="closeNav()">📋 Klasyfikacja generalna</a></li>
      <li><a href="#" onclick="_navCall('openScorerModal','/memorial-2026');return false;">👑 Król Strzelców</a></li>
      <li><a href="#" onclick="_navCall('openTeamsModal','/memorial-2026');return false;">📋 Drużyny</a></li>
      <li><a href="#" onclick="_navCall('openLineupsModal','/memorial-2026');return false;">👥 Składy meczowe</a></li>
      <li><a href="#" onclick="_navCall('openStatsModal','/memorial-2026');return false;">📊 Statystyki drużyn</a></li>
      <li><a href="#" onclick="_navCall('openTournamentStatsModal','/memorial-2026');return false;">📈 Statystyki turnieju</a></li>
      <li><a href="#lokalizacja" onclick="closeNav()">📍 Lokalizacja</a></li>
      <li><a href="#" onclick="_navCall('openPhotosModal','/memorial-2026');return false;">📸 Zdjęcia z edycji</a></li>
      <li class="nav-divider"></li>
      <li class="nav-folder" id="nav-docs-folder">
        <a href="#" class="nav-folder-toggle" onclick="toggleNavFolder('nav-docs-folder');return false;">
          📁 Dokumenty 2026 <span class="nav-folder-arrow">▶</span>
        </a>
        <ul class="nav-folder-sub">
          <li id="nav-docs-placeholder"><span class="nav-muted">Dokumenty organizacyjne są przechowywane poza publicznym repozytorium.</span></li>
          <li><a href="/assets/raport-memorial-2026.html" target="_blank" rel="noopener" onclick="closeNav();">📊 Raport turnieju</a></li>
        </ul>
      </li>`;

    // Strona edycji (2027 i dalej): to samo menu co w archiwum 2026, bez zdjęć i dokumentów edycji
    const editionPath = `/memorial-${pageYear}`;
    const editionSectionLinks = `
      <li><a href="#terminarz" onclick="closeNav()">📅 Terminarz</a></li>
      <li><a href="#tabele" onclick="closeNav()">📊 Tabele</a></li>
      <li><a href="#faza-pucharowa" onclick="closeNav()">🥊 Faza Pucharowa</a></li>
      <li><a href="#klasyfikacja" onclick="closeNav()">📋 Klasyfikacja generalna</a></li>
      <li><a href="#" onclick="_navCall('openScorerModal','${editionPath}');return false;">👑 Król Strzelców</a></li>
      <li><a href="#" onclick="_navCall('openTeamsModal','${editionPath}');return false;">📋 Drużyny</a></li>
      <li><a href="#" onclick="_navCall('openLineupsModal','${editionPath}');return false;">👥 Składy meczowe</a></li>
      <li><a href="#" onclick="_navCall('openStatsModal','${editionPath}');return false;">📊 Statystyki drużyn</a></li>
      <li><a href="#" onclick="_navCall('openTournamentStatsModal','${editionPath}');return false;">📈 Statystyki turnieju</a></li>
      <li><a href="#lokalizacja" onclick="closeNav()">📍 Lokalizacja</a></li>`;

    const pageSectionLinks = isArchive2026
      ? archiveSectionLinks
      : isEditionPage
        ? editionSectionLinks
        : homeSectionLinks;

    return `
      <div class="hamburger-wrap" id="hamburger-wrap">
        <button class="hamburger" id="hamburger" aria-label="Menu"
                onclick="event.stopPropagation();toggleNav()">
          <span></span><span></span><span></span>
        </button>
        <span class="hamburger-label" onclick="toggleNav()" style="cursor:pointer">Menu</span>
      </div>

      <div class="nav-center-group">
        ${memorialLink}
        ${nextEditionLink}
        ${editionsLink}
      </div>

      <div class="nav-actions-desktop">
        <button class="nav-icon-btn" onclick="shareSite()" title="Kopiuj link / Udostępnij">
          <span>📤</span><span>Udostępnij</span>
        </button>
      </div>

      <ul class="nav-links" id="nav-links">
        <li id="notif-btn-li"${hasActiveNotifications ? '' : ' style="display:none"'}>
          <a href="#" id="notif-btn" onclick="if(window.openNotifPanel)window.openNotifPanel();closeNav();return false;"
             >🔔 Powiadomienia</a>
        </li>
        <li><a href="${isHome ? '#' : '/'}"
               onclick="${isHome
                 ? 'window.scrollTo({top:0,behavior:\'smooth\'});closeNav();return false;'
                 : 'closeNav()'}">🏠 Strona Memoriału</a></li>
        ${isEditionPage
          ? `<li><a href="/memorial-${pageYear}" onclick="closeNav()">⚽ Edycja ${pageYear}</a></li>`
          : `<li data-current-edition="mobile" style="display:none"><a href="/" onclick="closeNav()">⚽ Edycja</a></li>`}
        <li><a href="/historia-edycji"
               onclick="closeNav();openEditionsModal();return false;">🏆 Wybierz edycję</a></li>
        <li class="nav-divider"></li>
        ${pageSectionLinks}
        <li class="nav-divider"></li>
        <li><a href="#" onclick="shareSite();closeNav();return false;">📤 Udostępnij</a></li>
        <li class="nav-mobile-only"${isArchive2026 ? ' style="display:none"' : ''}>
          <a href="#" onclick="installPWA();closeNav();return false;">📲 Dodaj do ekranu głównego</a>
        </li>
        <li><a href="#" onclick="if(window.openFeedbackModal)window.openFeedbackModal();closeNav();return false;">🐛 Zgłoś problem / sugestię</a></li>
      </ul>`;
  }

  // ── HTML modali (wstrzykiwane raz do <body>) ─────────────────────
  const MODALS_HTML = `
    <div id="editions-modal" class="modal-overlay" role="dialog" aria-modal="true"
         aria-labelledby="editions-modal-title" onclick="closeEditionsModal()">
      <div class="modal-box editions-modal-box" onclick="event.stopPropagation()">
        <div class="modal-head">
          <span id="editions-modal-title">🏆 Wybierz edycję Memoriału</span>
          <button class="modal-close" type="button" aria-label="Zamknij wybór edycji"
                  onclick="closeEditionsModal()">✕</button>
        </div>
        <div class="modal-body editions-modal-body">
          <div id="editions-list" class="editions-list"></div>
        </div>
      </div>
    </div>

    <div id="calendar-modal" class="modal-overlay" onclick="closeCalendarModal()">
      <div class="modal-box modal-box-small" onclick="event.stopPropagation()">
        <div class="modal-head">
          <span>📅 Dodaj do kalendarza</span>
          <div style="display:flex;gap:.5rem;align-items:center">
            <button class="modal-close" onclick="closeCalendarModal()">✕</button>
          </div>
        </div>
        <div class="modal-body">
          <div class="calendar-options">
            <button class="calendar-option-btn" onclick="calendarAddGoogle()">📅 Google Calendar</button>
            <button class="calendar-option-btn" onclick="calendarAddIos()">🍎 Apple / Outlook (.ics)</button>
            <button class="calendar-option-btn" onclick="calendarDownloadIcs()">⬇️ Pobierz plik .ics</button>
          </div>
        </div>
      </div>
    </div>

    <div id="pwa-modal" class="modal-overlay" onclick="closePwaModal()">
      <div class="modal-box modal-box-small" onclick="event.stopPropagation()">
        <div class="modal-head">
          <span>📲 Dodaj do ekranu głównego</span>
          <button class="modal-close" onclick="closePwaModal()">✕</button>
        </div>
        <div class="modal-body" id="pwa-modal-body"
             style="padding:1.25rem;line-height:1.7;font-size:.92rem"></div>
      </div>
    </div>

    <div id="feedback-modal" class="modal-overlay" onclick="closeFeedbackModal()">
      <div class="modal-box modal-box-small" onclick="event.stopPropagation()">
        <div class="modal-head">
          <span>🐛 Zgłoś problem / sugestię</span>
          <button class="modal-close" onclick="closeFeedbackModal()">✕</button>
        </div>
        <div class="modal-body" style="padding:1.25rem">
          <form id="feedback-form" onsubmit="submitFeedback(event)" style="display:flex;flex-direction:column;gap:.75rem">
            <div>
              <label style="font-size:.85rem;font-weight:600;display:block;margin-bottom:.3rem">Typ zgłoszenia</label>
              <select id="feedback-type" style="width:100%;padding:.5rem;border-radius:6px;border:1px solid var(--border);background:var(--surface);color:var(--text)">
                <option value="Bug">🐛 Bug / błąd</option>
                <option value="Sugestia">💡 Sugestia</option>
                <option value="Pytanie">❓ Pytanie</option>
              </select>
            </div>
            <div>
              <label style="font-size:.85rem;font-weight:600;display:block;margin-bottom:.3rem">Opis</label>
              <textarea id="feedback-desc" rows="4" required placeholder="Opisz co nie działa lub co chcesz zaproponować..."
                style="width:100%;padding:.5rem;border-radius:6px;border:1px solid var(--border);background:var(--surface);color:var(--text);resize:vertical;box-sizing:border-box;font-family:inherit;font-size:.9rem"></textarea>
            </div>
            <div>
              <div class="cf-turnstile" data-sitekey="0x4AAAAAADlFCKvv7-atQRDg" data-theme="dark"></div>
            </div>
            <div id="feedback-status" style="font-size:.85rem;min-height:1.2em"></div>
            <button type="submit" id="feedback-submit"
              style="background:var(--accent);color:#fff;font-weight:700;padding:.6rem 1.2rem;border:none;border-radius:6px;cursor:pointer;font-size:.9rem">
              📤 Wyślij
            </button>
          </form>
        </div>
      </div>
    </div>

    <div id="notif-panel-overlay" class="modal-overlay" onclick="closeNotifPanel()">
      <div class="modal-box modal-box-small" onclick="event.stopPropagation()" style="max-width:380px">
        <div class="modal-head">
          <span>🔔 Ustawienia powiadomień</span>
          <button class="modal-close" onclick="closeNotifPanel()">✕</button>
        </div>
        <div class="modal-body" id="notif-panel-body" style="padding:1.25rem">
          <p style="text-align:center;color:var(--text-secondary);font-size:.9rem">⏳ Ładowanie...</p>
        </div>
      </div>
    </div>`;

  // ── Inicjalizacja po załadowaniu DOM ─────────────────────────────
  function init() {
    // Wstrzyknij HTML nawigacji
    const navInner = document.querySelector('#main-nav .nav-inner');
    if (navInner) navInner.innerHTML = buildNavHTML();
    loadDocLinks();
    loadCurrentEditionLinks();
    syncStickyLayout();

    // Wstrzyknij modalne okna (tylko raz)
    if (!document.getElementById('calendar-modal')) {
      document.body.insertAdjacentHTML('beforeend', MODALS_HTML);
    }
    refreshEditionsModal();

    if (new URLSearchParams(window.location.search).get('historia') === '1') {
      setTimeout(function () { window.openEditionsModal(); }, 0);
    }

    // Załaduj Cloudflare Turnstile jeśli nie jest jeszcze załadowany
    if (!document.getElementById('cf-turnstile-script')) {
      const s = document.createElement('script');
      s.id = 'cf-turnstile-script';
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
      s.async = true;
      s.defer = true;
      document.head.appendChild(s);
    }

    registerServiceWorker();

    // Zamknij menu po kliknięciu poza nim
    document.addEventListener('click', function (e) {
      const nav = document.getElementById('main-nav');
      if (nav && !nav.contains(e.target)) closeNav();
    });
  }

  // Uruchom od razu jeśli DOM gotowy, lub poczekaj na DOMContentLoaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Fallback: jeśli nav nadal pusty po 400ms (np. iOS Safari edge-case), spróbuj ponownie
  setTimeout(function () {
    var inner = document.querySelector('#main-nav .nav-inner');
    if (inner && !inner.hasChildNodes()) init();
  }, 400);

  function syncStickyLayout() {
    var header = document.querySelector('header');
    var nav = document.getElementById('main-nav');
    if (!header || !nav) return;

    var headerH = header.offsetHeight || 0;
    nav.style.top = headerH + 'px';

    var stickyOffset = headerH + (nav.offsetHeight || 0);
    document.documentElement.style.setProperty('--sticky-offset', stickyOffset + 'px');
    document.documentElement.style.setProperty('--history-sidebar-top', (stickyOffset + 12) + 'px');
  }

  window.syncStickyLayout = syncStickyLayout;
  window.addEventListener('load', syncStickyLayout);
  window.addEventListener('resize', syncStickyLayout);
  setTimeout(syncStickyLayout, 80);
  setTimeout(syncStickyLayout, 450);

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then(function (reg) {
        window._swReg = window._swReg || reg;
        if (typeof reg.update === 'function') reg.update().catch(function () {});
      })
      .catch(function (err) {
        console.warn('[pwa] Service Worker registration failed:', err);
      });
  }

  // ── Funkcje hamburger menu ───────────────────────────────────────
  window.toggleNav = function () {
    const isOpen = document.getElementById('nav-links').classList.toggle('open');
    document.getElementById('hamburger').classList.toggle('open');
    const fab = document.getElementById('help-fab');
    if (fab) fab.style.visibility = isOpen ? 'hidden' : '';
  };

  window.closeNav = function () {
    document.getElementById('nav-links').classList.remove('open');
    document.getElementById('hamburger').classList.remove('open');
    const fab = document.getElementById('help-fab');
    if (fab) fab.style.visibility = '';
  };

  window.toggleNavFolder = function (id) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('open');
  };

  window.openEditionsModal = function () {
    window.closeNav();
    const modal = document.getElementById('editions-modal');
    if (!modal) return;
    refreshEditionsModal();
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    const closeButton = modal.querySelector('.modal-close');
    if (closeButton) closeButton.focus();
  };

  window.closeEditionsModal = function () {
    const modal = document.getElementById('editions-modal');
    if (!modal) return;
    modal.classList.remove('open');
    document.body.style.overflow = '';
  };

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') window.closeEditionsModal();
  });

  // Wywołaj funkcję modal jeśli istnieje na tej stronie, lub przejdź na home
  window._navCall = function (fnName, prefix) {
    closeNav();
    if (typeof window[fnName] === 'function') {
      window[fnName]();
    } else {
      sessionStorage.setItem('pending-nav-action', fnName);
      window.location.href = prefix || '/';
    }
  };

  // ── Kalendarz ────────────────────────────────────────────────────
  function buildAlarm(trigger, description) {
    return [
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:' + trigger,
      'DESCRIPTION:' + description,
      'END:VALARM'
    ].join('\r\n');
  }

  function buildIcs() {
    const alarms = [
      buildAlarm('-P3D',   '📅 Za 3 dni: I Memoriał im. Bolesława Groszkowskiego'),
      buildAlarm('-P1D',   '📅 Jutro: I Memoriał im. Bolesława Groszkowskiego'),
      buildAlarm('-PT2H',  '⏰ Za 2 godziny: I Memoriał im. Bolesława Groszkowskiego'),
      buildAlarm('-PT30M', '⚽ Za 30 minut: I Memoriał im. Bolesława Groszkowskiego'),
    ].join('\r\n');

    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0',
      'PRODID:-//Memorial Groszkowski//PL', 'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:memorial-groszkowski-2026@z4quuu.com',
      'DTSTAMP:20260601T000000Z',
      'DTSTART:20260628T063000Z', 'DTEND:20260628T111500Z',
      'SUMMARY:I Memoriał im. Bolesława Groszkowskiego',
      'DESCRIPTION:Turniej piłki nożnej – wyniki na żywo: https://memorial.z4quuu.com/',
      'LOCATION:Boisko gminne w Gwiździnach',
      alarms,
      'END:VEVENT', 'END:VCALENDAR'
    ].join('\r\n');
  }

  window.addToCalendar = function () {
    document.getElementById('calendar-modal').classList.add('open');
    document.body.style.overflow = 'hidden';
  };

  window.closeCalendarModal = function () {
    document.getElementById('calendar-modal').classList.remove('open');
    document.body.style.overflow = '';
  };

  window.calendarAddGoogle = function () {
    window.open(
      'https://calendar.google.com/calendar/render?action=TEMPLATE'
      + '&text='     + encodeURIComponent('I Memoriał im. Bolesława Groszkowskiego')
      + '&dates=20260628T063000Z/20260628T111500Z'
      + '&details='  + encodeURIComponent('Turniej piłki nożnej – wyniki na żywo: https://memorial.z4quuu.com/')
      + '&location=' + encodeURIComponent('Boisko gminne w Gwiździnach'),
      '_blank'
    );
    closeCalendarModal();
  };

  window.calendarAddIos = function () {
    const ua = navigator.userAgent;
    const isIos    = /iPhone|iPad|iPod/i.test(ua);
    const isSafari = /Safari/.test(ua) && !/Chrome|CriOS|FxiOS|EdgA|OPiOS/.test(ua);
    if (isSafari) {
      window.location.href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(buildIcs());
      closeCalendarModal();
    } else if (isIos) {
      // Inne przeglądarki na iOS nie mogą dodać do Apple Calendar
      closeCalendarModal();
      showToast('ℹ️ Otwórz tę stronę w Safari, aby dodać do Apple Calendar');
    } else {
      calendarDownloadIcs();
    }
  };

  window.calendarDownloadIcs = function () {
    const blob = new Blob([buildIcs()], { type: 'text/calendar;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = Object.assign(document.createElement('a'), {
      href: url, download: 'Memorial-Groszkowskiego-2026.ics'
    });
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
    closeCalendarModal();
  };

  // ── Udostępnianie ────────────────────────────────────────────────
  window.shareSite = async function () {
    const url = window.location.origin + window.location.pathname + window.location.hash;
    const title = isArchive2026
      ? 'I Memoriał im. Bolesława Groszkowskiego — 2026'
      : isEditionPage
        ? 'Memoriał im. Bolesława Groszkowskiego — ' + pageYear
        : 'Memoriał im. Bolesława Groszkowskiego';
    const text = isArchive2026
      ? 'Archiwum wyników edycji 2026.'
      : isEditionPage
        ? 'Strona edycji ' + pageYear + '.'
        : 'Pamięć, sport i wspólnota w Gwiździnach.';
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);

    // navigator.share: iOS, Android, Mac Safari → natywny share sheet
    if (navigator.share) {
      try {
        await navigator.share({
          title,
          text,
          url
        });
      } catch (e) { /* użytkownik anulował */ }
      return;
    }

    // iOS bez navigator.share (HTTP lub stara przeglądarka) → pokaż URL
    if (isIos) {
      showToast('🔗 ' + url);
      return;
    }

    // Desktop (Chrome/Firefox na PC/Mac bez share) → kopiuj do schowka
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = Object.assign(document.createElement('textarea'), {
          value: url, style: 'position:fixed;top:0;left:0;opacity:0'
        });
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast('📋 Link skopiowany do schowka!');
    } catch (e) { alert(url); }
  };

  window.showToast = function (msg) {
    let t = document.getElementById('toast-msg');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast-msg';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2800);
  };

  // ── PWA: Dodaj do ekranu głównego ───────────────────────────────
  let deferredInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    if (isArchive2026) return;
    deferredInstallPrompt = e;
    _tryShowInstallModal();
  });

  // ── Pomocnicze: pamięć wyboru użytkownika ────────────────────────
  // localStorage:
  //   'pwa-modal'   = 'never' | 'snooze:TIMESTAMP'
  //   'push-modal'  = 'never' | 'snooze:TIMESTAMP'
  // sessionStorage:
  //   'pwa-modal-shown'  = '1'  (zamknięto X w tej sesji)
  //   'push-modal-shown' = '1'

  function _modalAllowed(key) {
    const v = localStorage.getItem(key);
    if (v === 'never') return false;
    if (v && v.startsWith('snooze:') && Date.now() < parseInt(v.slice(7))) return false;
    if (sessionStorage.getItem(key + '-shown') === '1') return false;
    return true;
  }

  // Lista dokumentów (PDF) pochodzi z prywatnego repozytorium danych: /assets/pdf/index.json
  // Format: [{ "title": "📜 Regulamin", "file": "Regulamin.pdf" }]. Brak pliku = zostaje komunikat.
  function loadDocLinks() {
    const slot = document.getElementById('nav-docs-placeholder');
    if (!slot) return;
    fetch('/assets/pdf/index.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(list => {
        if (!Array.isArray(list) || !list.length) return;
        const frag = document.createDocumentFragment();
        list.forEach(item => {
          const file = String(item && item.file || '');
          const title = String(item && item.title || '').slice(0, 80);
          if (!title || !/^[\w.\-]+\.pdf$/i.test(file)) return;
          const li = document.createElement('li');
          const a = document.createElement('a');
          a.href = '#';
          a.textContent = title;
          a.addEventListener('click', e => { e.preventDefault(); openPdf('/assets/pdf/' + encodeURIComponent(file)); });
          li.appendChild(a);
          frag.appendChild(li);
        });
        if (frag.childNodes.length) slot.replaceWith(frag);
      })
      .catch(() => { /* brak manifestu — publiczna wersja bez dokumentów */ });
  }

  function _createModal(id, icon, title, desc, primaryLabel, storageKey, onPrimary) {
    if (document.getElementById(id)) return;
    const overlay = document.createElement('div');
    overlay.id = id;
    overlay.className = 'pwa-modal-overlay';
    overlay.innerHTML = `
      <div class="pwa-modal-box">
        <div class="pm-icon">${icon}</div>
        <div class="pm-title">${title}</div>
        <div class="pm-desc">${desc}</div>
        <div class="pm-btns">
          <button class="btn-pm-primary"     data-action="primary">${primaryLabel}</button>
          <button class="btn-pm-secondary"   data-action="snooze">🕐 Przypomnij mi później</button>
          <button class="btn-pm-secondary"   data-action="never">🚫 Nie pokazuj ponownie</button>
          <button class="btn-pm-secondary"   data-action="close">✕ Zamknij</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('show'));

    overlay.addEventListener('click', e => {
      const action = e.target.closest('[data-action]')?.dataset.action;
      if (!action) return;
      _hideModal(overlay);
      sessionStorage.setItem(storageKey + '-shown', '1');
      if (action === 'primary') { onPrimary(); }
      else if (action === 'snooze') { localStorage.setItem(storageKey, 'snooze:' + (Date.now() + 7*24*60*60*1000)); }
      else if (action === 'never')  { localStorage.setItem(storageKey, 'never'); }
      // 'close' → brak zapisu = pokaż przy następnym otwarciu strony
    });
  }

  function _hideModal(el) {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }

  // ── Modal 1: Zainstaluj aplikację ────────────────────────────────
  function _tryShowInstallModal() {
    if (isArchive2026) return;
    const isPwa = window.matchMedia('(display-mode: standalone)').matches
               || window.navigator.standalone === true;
    if (isPwa) return;
    if (!_modalAllowed('pwa-modal')) return;
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (!deferredInstallPrompt && !isIos) return;

    setTimeout(() => {
      _createModal(
        'pwa-install-modal', '📲',
        'Zainstaluj aplikację Memoriału',
        'Miej informacje o kolejnych edycjach, zapisach i archiwum zawsze pod ręką.<br>Powiadomienia udostępnimy po uruchomieniu aktywnej edycji.',
        '📲 Zainstaluj aplikację',
        'pwa-modal',
        () => installPWA()
      );
    }, 2000);
  }

  // ── Modal 2: Włącz powiadomienia ────────────────────────────────
  function _tryShowPushModal() {
    if (!hasActiveNotifications) return;
    // Jeśli strona ma własną sekcję push — nie pokazuj modala
    if (document.getElementById('push-section')) return;
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const isPwa = window.matchMedia('(display-mode: standalone)').matches
               || window.navigator.standalone === true;
    // iOS bez PWA nie obsługuje push — pomiń
    if (isIos && !isPwa) return;
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    if (!_modalAllowed('push-modal')) return;

    setTimeout(() => {
      _createModal(
        'push-notify-modal', '🔔',
        'Włącz powiadomienia push',
        'Otrzymuj <strong>wyniki meczów na żywo</strong>, info o starcie turnieju i ogłoszenie Króla Strzelców — nawet gdy aplikacja jest zamknięta.',
        '🔔 Włącz powiadomienia',
        'push-modal',
        () => { if (window._toggleNotifications) window._toggleNotifications(); }
      );
    }, 1500);
  }

  // Sprawdź przy starcie — po pełnym załadowaniu strony
  window.addEventListener('load', () => {
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isIos) _tryShowInstallModal();
    _tryShowPushModal();
    // Zaktualizuj etykietę menu po inicjalizacji SW (z opóźnieniem, SW może jeszcze nie być gotowy)
    setTimeout(_updateNotifMenuLabel, 1500);
  });

  // Po zainstalowaniu — sprawdź dostępność powiadomień + zapisz statystykę
  window.addEventListener('appinstalled', () => {
    const m = document.getElementById('pwa-install-modal');
    if (m) _hideModal(m);
    localStorage.setItem('pwa-modal', 'never');
    setTimeout(_tryShowPushModal, 3000);
    // Zaloguj instalację na serwerze
    fetch('/push-api/log-install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ua: navigator.userAgent })
    }).catch(() => {});
  });

  window.installPWA = async function () {
    const ua = navigator.userAgent;
    const isIos    = /iPhone|iPad|iPod/i.test(ua);
    const isSafari = isIos && /Safari/i.test(ua) && !/CriOS|FxiOS/i.test(ua);

    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') deferredInstallPrompt = null;
      return;
    }

    if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone) {
      showPwaModal('<div style="text-align:center;padding:.5rem 0">✅ Aplikacja jest już dodana do ekranu głównego!</div>');
      return;
    }

    let html;
    if (isSafari) {
      html = `<p style="margin-bottom:.75rem;color:var(--accent2);font-weight:700">Safari (iOS) – krok po kroku:</p>
        <ol style="padding-left:1.25rem;display:flex;flex-direction:column;gap:.5rem">
          <li>Naciśnij <strong>Udostępnij ⬆️</strong> na dole ekranu Safari</li>
          <li>Wybierz <strong>„Dodaj do ekranu głównego"</strong></li>
          <li>Naciśnij <strong>„Dodaj"</strong></li>
        </ol>
        <p style="margin-top:.85rem;color:var(--muted);font-size:.82rem">Ikona pojawi się na ekranie głównym i strona otworzy się jak aplikacja.</p>`;
    } else if (/CriOS/i.test(ua)) {
      html = `<p style="margin-bottom:.75rem;color:var(--accent2);font-weight:700">Chrome na iOS:</p>
        <p style="margin-bottom:.85rem;line-height:1.6;font-size:.9rem">
          PWA można zainstalować tylko przez <strong>Safari</strong>.<br>
          Chrome na iOS nie obsługuje dodawania do ekranu głównego.
        </p>
        <p style="margin-bottom:.5rem;color:var(--accent2);font-weight:700;font-size:.9rem">Jak to zrobić w Safari:</p>
        <ol style="padding-left:1.25rem;display:flex;flex-direction:column;gap:.5rem;font-size:.9rem">
          <li>Otwórz tę stronę w <strong>Safari</strong></li>
          <li>Naciśnij <strong>Udostępnij ⬆️</strong> na dole ekranu</li>
          <li>Wybierz <strong>„Dodaj do ekranu głównego"</strong></li>
          <li>Naciśnij <strong>„Dodaj"</strong></li>
        </ol>
        <p style="margin-top:.85rem;color:var(--muted);font-size:.82rem">Ikona pojawi się na ekranie głównym.</p>`;
    } else if (/FxiOS/i.test(ua)) {
      html = `<p style="color:var(--accent2);font-weight:700">Firefox (iOS):</p>
        <p style="margin-top:.5rem">Firefox na iOS nie obsługuje PWA.<br>Otwórz w <strong>Safari</strong> i dodaj stamtąd.</p>`;
    } else {
      html = `<p style="margin-bottom:.75rem;color:var(--accent2);font-weight:700">Jak dodać do ekranu głównego:</p>
        <ul style="padding-left:1.25rem;display:flex;flex-direction:column;gap:.4rem">
          <li><strong>Android Chrome:</strong> Menu ⋮ → „Dodaj do ekranu głównego"</li>
          <li><strong>iOS Safari:</strong> Udostępnij ⬆️ → „Dodaj do ekranu głównego"</li>
          <li><strong>Samsung Internet:</strong> Menu → „Dodaj stronę do" → Ekran główny</li>
        </ul>`;
    }
    showPwaModal(html);
  };

  window.showPwaModal = function (html, title) {
    const headerSpan = document.querySelector('#pwa-modal .modal-head span');
    if (headerSpan) headerSpan.textContent = title || '📲 Dodaj do ekranu głównego';
    document.getElementById('pwa-modal-body').innerHTML = html;
    document.getElementById('pwa-modal').classList.add('open');
    document.body.style.overflow = 'hidden';
  };

  window.closePwaModal = function () {
    const headerSpan = document.querySelector('#pwa-modal .modal-head span');
    if (headerSpan) headerSpan.textContent = '📲 Dodaj do ekranu głównego';
    document.getElementById('pwa-modal').classList.remove('open');
    document.body.style.overflow = '';
  };

  // ── Feedback modal ───────────────────────────────────────────────
  const FEEDBACK_API = '/push-api/feedback';
  const NOTIF_API    = '/push-api';

  // ── Panel powiadomień (menu) ─────────────────────────────────────
  window.openNotifPanel = async function () {
    const overlay = document.getElementById('notif-panel-overlay');
    if (!overlay) return;
    _notifConfirmDisableMode = null;
    overlay.style.display = 'flex';
    await _renderNotifPanel();
  };

  window.closeNotifPanel = function () {
    const overlay = document.getElementById('notif-panel-overlay');
    if (overlay) overlay.style.display = 'none';
  };

  let _notifConfirmDisableMode = null; // null | 'all' | 'global'

  // Helper: pobierz klucz VAPID
  async function _getVapidKey() {
    if (window._vapidKey) return window._vapidKey;
    try {
      const r = await fetch(NOTIF_API + '/vapid-public-key');
      const d = await r.json();
      window._vapidKey = d.key;
    } catch(e) {}
    return window._vapidKey;
  }

  // Helper: base64url → Uint8Array
  function _b64ToUint8(b) {
    const p = '='.repeat((4 - b.length % 4) % 4);
    const s = (b + p).replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from([...atob(s)].map(c => c.charCodeAt(0)));
  }

  async function _renderNotifPanel() {
    const body = document.getElementById('notif-panel-body');
    if (!body) return;
    body.innerHTML = '<p style="text-align:center;color:var(--text-secondary);font-size:.9rem;padding:.5rem">⏳ Ładowanie...</p>';

    // iOS bez PWA nie obsługuje push — pokaż instrukcję instalacji
    const _isIosNonPwa = /iPhone|iPad|iPod/i.test(navigator.userAgent)
      && !(window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone);
    if (_isIosNonPwa) {
      body.innerHTML = `
        <div style="text-align:center;padding:.75rem 0">
          <div style="font-size:2rem;margin-bottom:.6rem">📲</div>
          <p style="font-size:.9rem;color:var(--text-secondary);line-height:1.6;margin-bottom:1rem">
            Powiadomienia push na iOS działają tylko w <strong>zainstalowanej aplikacji</strong> (PWA).<br>
            Zainstaluj aplikację, aby je włączyć.
          </p>
          <button onclick="closeNotifPanel();if(window.installPWA)window.installPWA();"
            style="padding:.6rem 1.4rem;border-radius:8px;border:none;background:var(--accent);color:#fff;font-weight:700;cursor:pointer;font-size:.9rem">
            📲 Jak zainstalować aplikację?
          </button>
        </div>`;
      return;
    }

    const reg = window._swReg || await navigator.serviceWorker.ready.catch(() => null);
    let sub = null;
    if (reg) { try { sub = await reg.pushManager.getSubscription(); } catch(e) {} }

    const fetchWithTimeout = (url, ms = 5000) =>
      Promise.race([fetch(url), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);

    let myTeams = [], globalEnabled = false;
    if (sub) {
      try {
        const r = await fetchWithTimeout(NOTIF_API + '/team-subs?endpoint=' + encodeURIComponent(sub.endpoint));
        const d = await r.json();
        myTeams = d.teams || [];
        globalEnabled = !!d.globalActive;
      } catch(e) { globalEnabled = false; }
    }

    // Synchronizuj oba przyciski z rzeczywistym stanem globalnym
    if (window.updateNotifBtn) window.updateNotifBtn(globalEnabled);
    if (window.updateAnnounceCard) window.updateAnnounceCard(globalEnabled);

    let teamsList = [];
    try {
      const r = await fetchWithTimeout(NOTIF_API + '/teams-list');
      const d = await r.json();
      teamsList = d.teams || [];
    } catch(e) {}
    // Fallback: użyj drużyn z danych turnieju (index.html) jeśli brak subskrybentów
    if (teamsList.length === 0 && window.allTeamNames) {
      teamsList = window.allTeamNames().filter(t => t && t !== 'TBA');
    }

    window._notifPanelSub = sub;

    // ── Liczba subskrybentów (baza+20, tylko gdy ≥30) ───────────────
    let subCountHTML = '';
    try {
      const testSubs = new URLSearchParams(window.location.search).get('testsubs');
      const rawCount = testSubs !== null
        ? (parseInt(testSubs) || 0)
        : await fetch(NOTIF_API + '/subscribers-count').then(r => r.json()).then(d => d.count || 0);
      const displayed = rawCount + 20;
      if (displayed >= 30) {
        subCountHTML = `<div style="text-align:center;margin-bottom:.75rem;font-size:.82rem;color:var(--muted,#94a3b8)">🔔 już <strong style="color:var(--accent)">${displayed}</strong> osób włączyło powiadomienia</div>`;
        if (window._updateSubCountDisplay) window._updateSubCountDisplay(rawCount);
      }
    } catch(e) {}

    // ── Sekcja 1: Wszystkie powiadomienia ──────────────────────────
    const globalColor  = globalEnabled ? '#22c55e' : '#ef4444';
    const globalStatus = globalEnabled ? '✅ Włączone'
      : (sub && myTeams.length > 0 ? '❌ Wyłączone (powiadomienia drużyn aktywne)' : '❌ Wyłączone');

    let globalActionHTML;
    if (_notifConfirmDisableMode === 'all') {
      globalActionHTML = `
        <div style="margin-top:.7rem;padding:.7rem;border-radius:8px;background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.3)">
          <div style="font-size:.82rem;font-weight:700;color:#ef4444;margin-bottom:.4rem">⚠️ Nie dostaniesz już:</div>
          <ul style="font-size:.82rem;color:var(--text-secondary);margin:0 0 .6rem 1.1rem;line-height:1.7;padding:0">
            <li>Wyniki meczów KO (ćwierćfinały, półfinały, finał)</li>
            <li>Turniej za godzinę / Turniej się rozpoczął</li>
            <li>Zakończenie fazy grupowej</li>
            <li>Finał za 30 minut</li>
            <li>Król Strzelców</li>
            <li>Zdjęcia z turnieju</li>
            <li>Wyniki meczów swojej drużyny</li>
          </ul>
          <div style="display:flex;gap:.5rem">
            <button onclick="window._notifPanelAction('disable-confirm-all')"
              style="flex:1;padding:.45rem .7rem;border-radius:6px;border:none;background:#ef4444;color:#fff;font-weight:700;cursor:pointer;font-size:.83rem">
              ✓ Wyłącz wszystkie
            </button>
            <button onclick="window._notifPanelAction('cancel-disable')"
              style="flex:1;padding:.45rem .7rem;border-radius:6px;border:none;background:var(--surface-2,#334155);color:var(--text);font-weight:700;cursor:pointer;font-size:.83rem">
              ✕ Anuluj
            </button>
          </div>
        </div>`;
    } else if (_notifConfirmDisableMode === 'global') {
      globalActionHTML = `
        <div style="margin-top:.7rem;padding:.7rem;border-radius:8px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.3)">
          <div style="font-size:.82rem;font-weight:700;color:#f59e0b;margin-bottom:.4rem">ℹ️ Powiadomienia drużyn pozostaną aktywne</div>
          <div style="font-size:.82rem;color:var(--text-secondary);margin-bottom:.6rem;line-height:1.5">
            Wyłączysz tylko powiadomienia globalne (KO, turniej, finał). Powiadomienia o meczach swojej drużyny dalej będą działać.
          </div>
          <div style="display:flex;gap:.5rem">
            <button onclick="window._notifPanelAction('disable-confirm-global')"
              style="flex:1;padding:.45rem .7rem;border-radius:6px;border:none;background:#f59e0b;color:#fff;font-weight:700;cursor:pointer;font-size:.83rem">
              ✓ Wyłącz globalne
            </button>
            <button onclick="window._notifPanelAction('cancel-disable')"
              style="flex:1;padding:.45rem .7rem;border-radius:6px;border:none;background:var(--surface-2,#334155);color:var(--text);font-weight:700;cursor:pointer;font-size:.83rem">
              ✕ Anuluj
            </button>
          </div>
        </div>`;
    } else if (globalEnabled) {
      globalActionHTML = `
        <button onclick="window._notifPanelAction('disable-ask-all')"
          style="margin-top:.5rem;padding:.4rem .9rem;border-radius:6px;border:none;background:#ef4444;color:#fff;font-weight:700;cursor:pointer;font-size:.83rem">
          🔕 Wyłącz wszystkie
        </button>
        <button onclick="window._notifPanelAction('disable-ask-global')"
          style="margin-top:.4rem;padding:.4rem .9rem;border-radius:6px;border:none;background:rgba(239,68,68,.18);color:#ef4444;font-weight:700;cursor:pointer;font-size:.83rem;width:100%;box-sizing:border-box">
          🔕 Wyłącz globalne (drużyny zostają)
        </button>`;
    } else {
      globalActionHTML = `
        <button onclick="window._notifPanelAction('enable-global')"
          style="margin-top:.5rem;padding:.4rem .9rem;border-radius:6px;border:none;background:var(--accent);color:#fff;font-weight:700;cursor:pointer;font-size:.83rem">
          🔔 Włącz wszystkie powiadomienia
        </button>`;
    }

    // ── Sekcja 2: Powiadomienia drużyn ────────────────────────────
    let teamsBodyHTML;
    if (!sub) {
      teamsBodyHTML = `
        <p style="font-size:.82rem;color:var(--text-secondary);margin:.4rem 0 .7rem;line-height:1.5">
          Otrzymuj powiadomienie przy każdym meczu swojej drużyny — bez włączania wszystkich powiadomień.
        </p>
        <button onclick="window._notifPanelAction('enable-teams-only')"
          style="width:100%;padding:.5rem;border-radius:6px;border:none;background:var(--accent);color:#fff;font-weight:700;cursor:pointer;font-size:.88rem">
          🔔 Aktywuj powiadomienia drużyn
        </button>`;
    } else if (teamsList.length === 0) {
      teamsBodyHTML = `<p style="font-size:.83rem;color:var(--text-secondary);margin-top:.4rem">Drużyny będą widoczne po wczytaniu danych turnieju.</p>`;
    } else {
      const checkboxes = teamsList.map((t) => {
        const name = typeof t === 'object' ? t.name : t;
        const lp   = typeof t === 'object' && t.lp ? t.lp : null;
        const tEsc = name.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
        return `<label style="display:flex;align-items:flex-start;gap:.35rem;font-size:.85rem;width:100%;cursor:pointer;padding:.15rem 0">
          <input type="checkbox" value="${tEsc}" ${myTeams.includes(name) ? 'checked' : ''}
                 onchange="window._toggleTeamSub(this)"
                 style="width:1.05em;height:1.05em;cursor:pointer;accent-color:var(--accent);flex-shrink:0;margin-top:.15rem">
          <span style="font-size:.75rem;color:var(--muted);min-width:1.4rem;font-weight:700;flex-shrink:0;padding-top:.1rem">${lp !== null ? lp + '.' : ''}</span>
          <span style="font-weight:500;white-space:normal;word-break:break-word;min-width:0;text-align:left;flex:1">${tEsc}</span>
        </label>`;
      }).join('');
      teamsBodyHTML = `
        <p style="font-size:.82rem;color:var(--text-secondary);margin:.4rem 0 .5rem;line-height:1.5">
          Wybierz drużyny — powiadomienie przy każdym meczu grupowym.
        </p>
        <div style="display:grid;grid-template-columns:1fr;gap:.2rem 0;margin-bottom:.25rem">${checkboxes}</div>
        <button onclick="window._notifPanelAction('disable-all-teams')"
          style="margin-top:.7rem;width:100%;padding:.45rem;border-radius:6px;border:none;background:rgba(239,68,68,.15);color:#ef4444;font-weight:700;cursor:pointer;font-size:.83rem">
          🔕 Wyłącz powiadomienia wszystkich drużyn
        </button>`;
    }

    body.innerHTML = `
      ${subCountHTML}
      <div style="display:flex;flex-direction:column;gap:.5rem">
        <div style="padding:.8rem;border-radius:8px;background:var(--surface-2,rgba(255,255,255,.05))">
          <div style="font-weight:700;font-size:.95rem">🌍 Wszystkie powiadomienia</div>
          <div style="font-size:.82rem;color:${globalColor};font-weight:600;margin-top:.15rem">${globalStatus}</div>
          ${globalActionHTML}
        </div>
        <div style="padding:.8rem;border-radius:8px;background:var(--surface-2,rgba(255,255,255,.05))">
          <div style="font-size:.82rem;font-weight:700;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.05em">📋 Powiadomienia drużyn</div>
          ${teamsBodyHTML}
        </div>
      </div>`;
  }

  async function _updateNotifMenuLabel() {
    const btn = document.getElementById('notif-btn');
    if (!btn) return;
    try {
      const reg = window._swReg || await navigator.serviceWorker.ready.catch(() => null);
      if (!reg) return;
      const sub = await reg.pushManager.getSubscription();
      btn.textContent = sub ? '⚙️ Ustawienia powiadomień' : '🔔 Powiadomienia';
    } catch(e) {}
  }

  // Centralny handler akcji panelu
  window._notifPanelAction = async function(action) {
    const reg = window._swReg;

    // Brak SW (non-PWA przeglądarka) → pokaż modal instalacji
    if ((action === 'enable-global' || action === 'enable-teams-only') && !reg) {
      closeNotifPanel();
      if (window.installPWA) window.installPWA();
      else if (window.showToast) showToast('📲 Zainstaluj aplikację, aby włączyć powiadomienia');
      return;
    }

    // Wyłącz powiadomienia wszystkich drużyn
    if (action === 'disable-all-teams') {
      const sub = window._notifPanelSub;
      if (!sub) { await _renderNotifPanel(); return; }
      const checkboxes = document.querySelectorAll('#notif-panel-body input[type=checkbox]:checked');
      for (const cb of checkboxes) {
        cb.checked = false;
        try {
          await fetch(NOTIF_API + '/unsubscribe-team', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: sub.endpoint, team: cb.value })
          });
        } catch(e) {}
      }
      if (window.showToast) showToast('🔕 Odsubskrybowano wszystkie drużyny');
      await _renderNotifPanel();
      return;
    }

    if (action === 'disable-ask-all') {
      _notifConfirmDisableMode = 'all';
      await _renderNotifPanel();
      return;
    }
    if (action === 'disable-ask-global') {
      _notifConfirmDisableMode = 'global';
      await _renderNotifPanel();
      return;
    }
    if (action === 'cancel-disable') {
      _notifConfirmDisableMode = null;
      await _renderNotifPanel();
      return;
    }
    if (action === 'disable-confirm-all') {
      _notifConfirmDisableMode = null;
      const existing = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
      if (!existing) { await _renderNotifPanel(); return; }
      try { await fetch(NOTIF_API + '/unsubscribe', { method: 'DELETE', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ endpoint: existing.endpoint }) }); } catch(e) {}
      try { await existing.unsubscribe(); } catch(e) {}
      if (window.showToast) showToast('🔕 Wszystkie powiadomienia wyłączone.');
      if (window.updateNotifBtn) window.updateNotifBtn(false);
      _updateNotifMenuLabel();
      await _renderNotifPanel();
      return;
    }
    if (action === 'disable-confirm-global') {
      _notifConfirmDisableMode = null;
      const existing = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
      if (!existing) { await _renderNotifPanel(); return; }
      try { await fetch(NOTIF_API + '/unsubscribe', { method: 'DELETE', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ endpoint: existing.endpoint }) }); } catch(e) {}
      if (window.showToast) showToast('🔕 Wyłączono globalne. Powiadomienia drużyn aktywne.');
      if (window.updateNotifBtn) window.updateNotifBtn(false);
      _updateNotifMenuLabel();
      await _renderNotifPanel();
      return;
    }
    if (action === 'enable-global') {
      const vapidKey = await _getVapidKey();
      if (!vapidKey || !reg) { if (window.showToast) showToast('❌ Błąd — spróbuj ponownie'); return; }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { if (window.showToast) showToast('⚠️ Brak zgody na powiadomienia.'); await _renderNotifPanel(); return; }
      try {
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: _b64ToUint8(vapidKey) });
        await fetch(NOTIF_API + '/subscribe', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(sub) });
        if (window.showToast) showToast('✅ Powiadomienia włączone!');
        if (window.updateNotifBtn) window.updateNotifBtn(true);
        _updateNotifMenuLabel();
      } catch(e) { if (window.showToast) showToast('❌ Nie udało się włączyć powiadomień.'); }
      await _renderNotifPanel();
      return;
    }
    if (action === 'enable-teams-only') {
      const vapidKey = await _getVapidKey();
      if (!vapidKey || !reg) { if (window.showToast) showToast('❌ Błąd — spróbuj ponownie'); return; }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { if (window.showToast) showToast('⚠️ Brak zgody na powiadomienia.'); await _renderNotifPanel(); return; }
      try {
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: _b64ToUint8(vapidKey) });
        window._notifPanelSub = sub;
        if (window.showToast) showToast('✅ Aktywowano — wybierz drużyny poniżej');
        _updateNotifMenuLabel();
      } catch(e) { if (window.showToast) showToast('❌ Nie udało się aktywować.'); }
      await _renderNotifPanel();
      return;
    }
  };

  // Stary _notifPanelToggle — fallback (push-section w index.html)
  window._notifPanelToggle = async function () {
    if (window._toggleNotifications) await window._toggleNotifications();
    _notifConfirmDisableMode = null;
    await _renderNotifPanel();
    _updateNotifMenuLabel();
  };

  window._toggleTeamSub = async function (checkbox) {
    const team    = checkbox.value;
    const checked = checkbox.checked;
    checkbox.disabled = true;

    let sub = window._notifPanelSub;
    // Jeśli brak subskrypcji push, utwórz ją
    if (!sub && window._swReg) {
      try {
        if (window._subscribeNotifications) await window._subscribeNotifications();
        sub = await window._swReg.pushManager.getSubscription();
        window._notifPanelSub = sub;
      } catch(e) {}
    }
    if (!sub) {
      checkbox.checked = !checked;
      checkbox.disabled = false;
      if (window.showToast) showToast('⚠️ Nie można aktywować — sprawdź uprawnienia przeglądarki');
      return;
    }
    try {
      if (checked) {
        await fetch(NOTIF_API + '/subscribe-team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: sub, team })
        });
        if (window.showToast) showToast('✅ Subskrybowano: ' + team);
      } else {
        await fetch(NOTIF_API + '/unsubscribe-team', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint, team })
        });
        if (window.showToast) showToast('🔕 Odsubskrybowano: ' + team);
      }
    } catch(e) {
      checkbox.checked = !checked;
      if (window.showToast) showToast('❌ Błąd zapisywania ustawień');
    }
    checkbox.disabled = false;
  };

  window.openFeedbackModal = function () {
    const form = document.getElementById('feedback-form');
    if (form) form.reset();
    const status = document.getElementById('feedback-status');
    if (status) status.textContent = '';
    const btn = document.getElementById('feedback-submit');
    if (btn) { btn.disabled = false; btn.textContent = '📤 Wyślij'; }
    document.getElementById('feedback-modal').classList.add('open');
    document.body.style.overflow = 'hidden';
  };

  window.closeFeedbackModal = function () {
    document.getElementById('feedback-modal').classList.remove('open');
    document.body.style.overflow = '';
  };

  window.submitFeedback = async function (e) {
    e.preventDefault();
    const type = document.getElementById('feedback-type').value;
    const desc = document.getElementById('feedback-desc').value.trim();
    const status = document.getElementById('feedback-status');
    const btn = document.getElementById('feedback-submit');

    if (!FEEDBACK_API) {
      status.style.color = 'var(--accent2)';
      status.textContent = '⚠️ Formularz nie jest jeszcze skonfigurowany.';
      return;
    }

    btn.disabled = true;
    btn.textContent = '⏳ Wysyłanie…';
    status.textContent = '';

    // Pobierz token Turnstile
    const turnstileInput = document.querySelector('.cf-turnstile [name="cf-turnstile-response"]');
    const cfToken = turnstileInput ? turnstileInput.value : '';

    try {
      const r = await fetch(FEEDBACK_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          desc,
          url: window.location.href,
          ua: navigator.userAgent,
          ts: new Date().toISOString(),
          cfToken
        })
      });
      const data = await r.json();
      if (!r.ok) {
        btn.disabled = false;
        btn.textContent = '📤 Wyślij';
        status.style.color = 'var(--accent2)';
        status.textContent = '❌ ' + (data.error || `Błąd serwera (${r.status})`);
        return;
      }
      status.style.color = 'green';
      status.textContent = '✅ Wysłano! Dziękuję za zgłoszenie.';
      btn.textContent = '✅ Wysłano';
      setTimeout(() => closeFeedbackModal(), 2000);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '📤 Wyślij';
      status.style.color = 'var(--accent2)';
      status.textContent = '❌ Błąd wysyłania. Sprawdź połączenie.';
    }
  };

  // ── Podgląd PDF ─────────────────────────────────────────────────
  // Walidacja: tylko pliki z /assets/pdf/*.pdf, bez path traversal
  function safePdfUrl(raw) {
    if (typeof raw !== 'string') return null;
    // Usuń ewentualny path traversal, przytnij spacje
    var clean = raw.replace(/\.\.\//g, '').replace(/\\/g, '').trim();
    // Akceptuj 'assets/...' lub '/assets/...' — tylko .pdf
    if (/^(\/)?assets\/pdf\/[^<>"'`\x00-\x1f]+\.pdf$/i.test(clean)) {
      return clean.startsWith('/') ? clean : '/' + clean;
    }
    return null;
  }

  var _pdfViewerPreviousOverflow = '';
  var _pdfJsPromise = null;
  var PDFJS_URL = '/assets/vendor/pdfjs/pdf.min.js';
  var PDFJS_WORKER_URL = '/assets/vendor/pdfjs/pdf.worker.min.js';

  function isIosPdfInlineBroken() {
    var ua = navigator.userAgent;
    var isiPhonePad = /iPhone|iPad|iPod/i.test(ua);
    var isIpadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    return isiPhonePad || isIpadOs;
  }

  function isMobilePdfViewer() {
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function loadScriptOnce(src, id) {
    return new Promise(function (resolve, reject) {
      var existing = document.getElementById(id);
      if (existing) {
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', reject, { once: true });
        if (window.pdfjsLib) resolve();
        return;
      }
      var script = document.createElement('script');
      script.id = id;
      script.src = src;
      script.async = true;
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  async function loadPdfJs() {
    if (!_pdfJsPromise) {
      _pdfJsPromise = loadScriptOnce(PDFJS_URL, 'pdfjs-lib-script').then(function () {
        var pdfjs = window.pdfjsLib;
        if (!pdfjs) throw new Error('pdfjsLib unavailable');
        pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
        return pdfjs;
      });
    }
    return _pdfJsPromise;
  }

  async function renderPdfCanvases(href, container) {
    var status = container.querySelector('.pdf-render-status');
    try {
      var pdfjs = await loadPdfJs();
      var response = await fetch(href, { cache: 'no-store' });
      if (!response.ok) throw new Error('PDF HTTP ' + response.status);
      var data = new Uint8Array(await response.arrayBuffer());
      var pdf;
      try {
        pdf = await pdfjs.getDocument({ data: data, isEvalSupported: false }).promise;
      } catch (workerErr) {
        console.warn('[openPdf] PDF.js worker failed, retrying without worker:', workerErr);
        pdf = await pdfjs.getDocument({ data: data, disableWorker: true, isEvalSupported: false }).promise;
      }
      if (!document.body.contains(container)) return;
      container.innerHTML = '';

      for (var pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
        if (!document.body.contains(container)) return;
        if (status) status.textContent = 'Wczytywanie PDF... ' + pageNo + '/' + pdf.numPages;

        var page = await pdf.getPage(pageNo);
        var baseViewport = page.getViewport({ scale: 1 });
        var availableWidth = Math.max(260, container.clientWidth - 24);
        var cssScale = availableWidth / baseViewport.width;
        var outputScale = Math.min(window.devicePixelRatio || 1, 2);
        var renderViewport = page.getViewport({ scale: cssScale * outputScale });

        var pageWrap = document.createElement('div');
        pageWrap.className = 'pdf-canvas-page';

        var canvas = document.createElement('canvas');
        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = Math.floor(renderViewport.width / outputScale) + 'px';
        canvas.style.height = Math.floor(renderViewport.height / outputScale) + 'px';

        pageWrap.appendChild(canvas);
        container.appendChild(pageWrap);

        await page.render({
          canvasContext: canvas.getContext('2d'),
          viewport: renderViewport
        }).promise;
        page.cleanup();
      }
    } catch (e) {
      console.warn('[openPdf] PDF.js render failed:', e);
      if (!document.body.contains(container)) return;
      container.innerHTML =
        '<div class="pdf-render-error">' +
        '<strong>Nie udało się wyświetlić podglądu PDF.</strong>' +
        '<span>Użyj przycisku otwierania albo pobierania na dole ekranu.</span>' +
        '</div>';
    }
  }

  function openPdfActionsModal(href, label, filename) {
    showPwaModal(
      '<div style="display:flex;gap:.6rem;flex-direction:column">' +
      '<button class="calendar-option-btn" onclick="window.open(\'' + href + '\',\'_blank\',\'noopener,noreferrer\');closePwaModal()">📄 Otwórz w nowej karcie</button>' +
      '<button class="calendar-option-btn" onclick="var a=document.createElement(\'a\');a.href=\'' + href + '\';a.download=\'' + filename + '\';document.body.appendChild(a);a.click();document.body.removeChild(a);closePwaModal()">⬇️ Pobierz PDF</button>' +
      '<button class="calendar-option-btn" onclick="var w=window.open(\'' + href + '\',\'_blank\');if(w){setTimeout(function(){w.print()},1000);}closePwaModal()">🖨️ Drukuj PDF</button>' +
      '</div>',
      '📄 ' + label
    );
  }

  function pdfIcon(name) {
    var icons = {
      back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
      share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M12 16V4"/><path d="M8 8l4-4 4 4"/></svg>',
      close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
      open: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10v10"/><path d="M7 17 17 7"/><path d="M5 5v14h14"/></svg>',
      download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>',
      print: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5"/><path d="M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v6H7z"/></svg>'
    };
    return icons[name] || '';
  }

  function makePdfButton(action, label, iconName) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pdf-action-btn pdf-action-' + action;
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.dataset.action = action;
    btn.innerHTML = pdfIcon(iconName);
    return btn;
  }

  async function pdfDownload(href, filename) {
    try {
      var response = await fetch(href, { cache: 'no-store' });
      if (!response.ok) throw new Error('PDF HTTP ' + response.status);
      var blob = await response.blob();
      var file = new File([blob], filename, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        await navigator.share({
          files: [file],
          title: filename
        });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      console.warn('[openPdf] File share download failed:', e);
    }

    var a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function pdfOpenExternal(href) {
    var a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  async function pdfShare(fullUrl, label) {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'I Memoriał - ' + label,
          url: fullUrl
        });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(fullUrl);
        showToast('Link do PDF skopiowany.');
        return;
      }
    } catch (e) {}

    showToast(fullUrl);
  }

  function pdfPrint(href) {
    var viewer = document.getElementById('pdf-viewer-overlay');
    if (viewer) {
      document.body.classList.add('pdf-printing');
      setTimeout(function () {
        try { window.print(); }
        finally {
          setTimeout(function () { document.body.classList.remove('pdf-printing'); }, 500);
        }
      }, 80);
      return;
    }

    var w = window.open(href, '_blank', 'noopener,noreferrer');
    if (w) setTimeout(function () { try { w.print(); } catch (e) {} }, 1000);
  }

  window.closePdfViewer = function () {
    var viewer = document.getElementById('pdf-viewer-overlay');
    if (!viewer) return;
    viewer.classList.remove('open');
    document.body.style.overflow = _pdfViewerPreviousOverflow;
    setTimeout(function () { viewer.remove(); }, 180);
  };

  function openPdfViewer(href, label, filename) {
    var existing = document.getElementById('pdf-viewer-overlay');
    if (existing) existing.remove();

    var fullUrl = location.origin + href;
    var overlay = document.createElement('div');
    overlay.id = 'pdf-viewer-overlay';
    overlay.className = 'pdf-viewer-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', label);

    var useCanvasRenderer = isIosPdfInlineBroken() || /Android/i.test(navigator.userAgent);
    var frame = null;
    var canvasViewer = null;
    if (useCanvasRenderer) {
      canvasViewer = document.createElement('div');
      canvasViewer.className = 'pdf-canvas-viewer';
      canvasViewer.innerHTML = '<div class="pdf-render-status">Wczytywanie PDF...</div>';
    } else {
      frame = document.createElement('iframe');
      frame.className = 'pdf-viewer-frame';
      frame.title = label;
      frame.src = href + '#toolbar=0&navpanes=0';
    }

    var title = document.createElement('div');
    title.className = 'pdf-viewer-title';
    title.textContent = label;

    var back = makePdfButton('close', 'Wróć', 'back');
    back.className += ' pdf-floating-back';

    var toolbar = document.createElement('div');
    toolbar.className = 'pdf-floating-toolbar';
    toolbar.appendChild(makePdfButton('share', 'Udostępnij PDF', 'share'));
    toolbar.appendChild(makePdfButton('close', 'Zamknij PDF', 'close'));
    toolbar.appendChild(makePdfButton('open', 'Otwórz PDF', 'open'));
    toolbar.appendChild(makePdfButton('download', 'Pobierz PDF', 'download'));
    toolbar.appendChild(makePdfButton('print', 'Drukuj PDF', 'print'));

    toolbar.addEventListener('click', function (e) {
      var action = e.target.closest('[data-action]')?.dataset.action;
      if (!action) return;
      if (action === 'close') closePdfViewer();
      else if (action === 'share') pdfShare(fullUrl, label);
      else if (action === 'open') pdfOpenExternal(href);
      else if (action === 'download') pdfDownload(href, filename);
      else if (action === 'print') pdfDownload(href, filename);
    });

    back.addEventListener('click', closePdfViewer);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) closePdfViewer();
    });
    document.addEventListener('keydown', function onPdfKey(e) {
      if (!document.getElementById('pdf-viewer-overlay')) {
        document.removeEventListener('keydown', onPdfKey);
        return;
      }
      if (e.key === 'Escape') closePdfViewer();
    });

    if (canvasViewer) overlay.appendChild(canvasViewer);
    else overlay.appendChild(frame);
    overlay.appendChild(title);
    overlay.appendChild(back);
    overlay.appendChild(toolbar);
    document.body.appendChild(overlay);
    _pdfViewerPreviousOverflow = document.body.style.overflow || '';
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(function () { overlay.classList.add('open'); });
    back.focus();
    if (canvasViewer) renderPdfCanvases(href, canvasViewer);
  }

  window.openPdf = function (href) {
    closeNav();
    var safeHref = safePdfUrl(href);
    if (!safeHref) { console.warn('[openPdf] Nieprawidłowy URL:', href); return; }
    href = safeHref;

    var filename = href.split('/').pop();
    var label = filename
      .replace(/\.pdf$/i, '')
      .replace(/[-_]/g, ' ')
      .replace(/I Memoria.*$/i, '')
      .trim() || 'Dokument PDF';

    if (isMobilePdfViewer()) openPdfViewer(href, label, filename);
    else openPdfActionsModal(href, label, filename);
  };

})();
