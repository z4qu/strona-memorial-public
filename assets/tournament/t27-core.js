/**
 * t27-core.js — rdzeń publicznej strony turnieju 2027: odpytywanie /push-api/t/state (co ~30 s, z ETag),
 * pomocniki bezpiecznego budowania DOM i rejestr odbiorców. Moduły widoku (t27-*.js) tylko rejestrują
 * odbiorców: T27.onState(cb), T27.onTeams(cb), T27.onNone(cb).
 * BEZPIECZEŃSTWO: dane wstawiaj przez T27.el(...) (textContent) — nigdy surowym innerHTML.
 */
(function () {
  'use strict';
  const API = '/push-api/t';
  const POLL_MS = 30000;
  const T27 = (window.T27 = { state: null, teams: null, updatedAt: null, none: false });
  const stateCbs = [], teamsCbs = [], noneCbs = [];
  let etag = null, timer = null, started = false;

  T27.el = function el(tag, attrs, ...children) {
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
  T27.clear = (node) => { while (node.firstChild) node.removeChild(node.firstChild); return node; };
  T27.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** Dodaje style modułu (jeden <style id> na moduł; CSP strony dopuszcza style inline). */
  T27.addStyle = function (id, css) {
    // identyfikator stylu jest w data-t27 (a nie w id — id modułów pokrywają się z id kontenerów na stronie)
    if (document.head.querySelector(`style[data-t27="${id}"]`)) return;
    const st = document.createElement('style');
    st.dataset.t27 = id; st.textContent = css; document.head.appendChild(st);
  };

  T27.fmtTime = (ts) => (ts ? String(ts).slice(11, 16) : '');
  T27.fmtDate = (ts) => { const s = String(ts || '').slice(0, 10).split('-'); return s.length === 3 ? `${s[2]}.${s[1]}.${s[0]}` : ''; };
  const STAGES = { GROUP: 'Faza grupowa', R16: '1/8 finału', QF: '1/4 finału', SF: 'Półfinał', THIRD: 'Mecz o 3. miejsce', FINAL: 'Finał' };
  T27.stageLabel = (s) => STAGES[s] || s;
  /** 'W:QF1' → 'zw. QF1', 'L:SF1' → 'przegr. SF1', kody miejsc ('A1') bez zmian. */
  T27.srcLabel = (src) => (src == null ? '' : String(src).replace(/^W:/, 'zw. ').replace(/^L:/, 'przegr. '));
  const STATE_ICON = { scheduled: '⏳', in_progress: '🟡', awaiting_result: '🕒', approved: '✅' };
  T27.stateIcon = (s) => STATE_ICON[s] || '';

  T27.onState = (cb) => { stateCbs.push(cb); if (T27.state) safe(cb, T27.state, T27.updatedAt); };
  T27.onTeams = (cb) => { teamsCbs.push(cb); if (T27.teams) safe(cb, T27.teams); };
  T27.onNone = (cb) => { noneCbs.push(cb); if (T27.none) safe(cb); };
  function safe(cb, ...args) { try { cb(...args); } catch (e) { console.error('[t27]', e); } }

  async function poll() {
    try {
      const res = await fetch(`${API}/state`, { headers: etag ? { 'If-None-Match': etag } : {}, cache: 'no-cache' });
      if (res.status === 304) return;
      if (res.status === 404) {
        if (!T27.none) { T27.none = true; T27.state = null; noneCbs.forEach((cb) => safe(cb)); }
        return;
      }
      if (!res.ok) return;
      etag = res.headers.get('ETag');
      T27.state = await res.json();
      T27.none = false;
      T27.updatedAt = new Date();
      stateCbs.forEach((cb) => safe(cb, T27.state, T27.updatedAt));
      const tr = await fetch(`${API}/teams`, { cache: 'no-cache' });
      if (tr.ok) { T27.teams = (await tr.json()).teams; teamsCbs.forEach((cb) => safe(cb, T27.teams)); }
    } catch (e) { /* brak sieci — spróbujemy przy następnym odpytaniu */ }
  }

  function schedule() {
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
  }

  T27.start = function () {
    if (started) return; started = true;
    poll(); schedule();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  };
  T27.refresh = () => { etag = null; return poll(); };

  document.addEventListener('DOMContentLoaded', () => {
    const placeholder = document.getElementById('t27-placeholder');
    const live = document.getElementById('t27-live');
    T27.onState((state) => {
      if (placeholder) placeholder.hidden = true;
      if (live) live.hidden = false;
      const t = state.tournament || {};
      if (t.name) document.title = `${t.name} — wyniki i tabele`;
      const badge = document.querySelector('.edition-placeholder-badge');
      if (badge) badge.textContent = `${t.year || ''} · Wyniki i tabele`;
    });
    T27.onNone(() => { if (placeholder) placeholder.hidden = false; if (live) live.hidden = true; });
    T27.start();
  });
})();
