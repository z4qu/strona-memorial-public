/**
 * admin/views/users.js — widok „Użytkownicy” (konta panelu). Nie zależy od turnieju (ctx.tid może być null).
 * Lista kont, zmiana hasła, aktywacja/dezaktywacja i dodawanie kont. Hasła nie są logowane ani trafiają do DOM poza polami type=password.
 */
(function () {
  'use strict';

  const MIN_PASSWORD = 12;
  const LOGIN_RE = /^[\p{L}\p{N}._-]{3,40}$/u;
  const INFO_TEXT = 'Wszystkie konta mają pełny dostęp do panelu. Konta kapitanów nie istnieją.';

  const passwordField = (label, name) => {
    const input = Admin.el('input', { type: 'password', name, autocomplete: 'new-password', spellcheck: false });
    return { input, field: Admin.el('label', { class: 'field' }, Admin.el('span', null, label), input) };
  };

  /** Zwraca komunikat błędu hasła albo null, gdy hasło jest poprawne. */
  function passwordError(p1, p2) {
    if (p1.length < MIN_PASSWORD) return `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków`;
    if (p1 !== p2) return 'Hasła nie są zgodne';
    return null;
  }

  Admin.register('users', {
    async render(container) {
      Admin.clear(container);

      const info = Admin.el('div', { class: 'card' }, Admin.el('p', { class: 'muted' }, INFO_TEXT));
      const listBody = Admin.el('div', { class: 'table-wrap' });
      const listCard = Admin.el('section', { class: 'card' }, Admin.el('h3', null, 'Konta'), listBody);

      // ── zmiana hasła (modal) ─────────────────────────────────────────
      function openPasswordModal(user) {
        const p1 = passwordField('Nowe hasło', 'password');
        const p2 = passwordField('Powtórz hasło', 'password2');
        const errBox = Admin.el('p', { class: 'error', role: 'alert' });
        const clearPasswords = () => { p1.input.value = ''; p2.input.value = ''; };

        Admin.modal({
          title: `Zmień hasło: ${user.login}`,
          body: Admin.el('div', null,
            Admin.el('p', { class: 'muted' }, `Minimum ${MIN_PASSWORD} znaków.`),
            p1.field, p2.field, errBox),
          onClose: clearPasswords,
          actions: [
            { label: 'Anuluj' },
            {
              label: 'Zapisz hasło', primary: true,
              onClick: async () => {
                const pw = p1.input.value;
                const pw2 = p2.input.value;
                const err = passwordError(pw, pw2);
                if (err) { errBox.textContent = err; return false; }
                errBox.textContent = '';
                try {
                  await Admin.api('PUT', `/admin/users/${user.id}/password`, { password: pw });
                  Admin.toast('Hasło zmienione', 'ok');
                  return true;
                } catch (e) {
                  errBox.textContent = Admin.errorText(e);
                  return false;
                } finally {
                  clearPasswords();
                }
              },
            },
          ],
        });
      }

      // ── aktywacja / dezaktywacja ─────────────────────────────────────
      async function toggleActive(user, btn) {
        const next = !user.active;
        if (!next) {
          const ok = await Admin.confirm(`Dezaktywować konto „${user.login}”? Nie będzie mogło się zalogować.`,
            { okLabel: 'Dezaktywuj', danger: true });
          if (!ok) return;
        }
        await Admin.busy(btn, async () => {
          await Admin.api('PUT', `/admin/users/${user.id}/active`, { active: next });
          Admin.toast(next ? 'Konto aktywowane' : 'Konto dezaktywowane', 'ok');
          await load();
        });
      }

      // ── lista ────────────────────────────────────────────────────────
      function renderList(users) {
        Admin.clear(listBody);
        if (!users.length) { listBody.appendChild(Admin.el('p', { class: 'muted' }, 'Brak kont.')); return; }
        const rows = users.map((u) => Admin.el('tr', null,
          Admin.el('td', null, u.login),
          Admin.el('td', null, Admin.el('span', { class: 'badge ' + (u.active ? 'ok' : 'err') }, u.active ? 'aktywne' : 'nieaktywne')),
          Admin.el('td', null, Admin.fmtDate(u.createdAt)),
          Admin.el('td', null, u.lastLogin ? `${Admin.fmtDate(u.lastLogin)} ${Admin.fmtTime(u.lastLogin)}` : '—'),
          Admin.el('td', null, Admin.el('div', { class: 'row' },
            Admin.el('button', { type: 'button', class: 'btn small', onclick: () => openPasswordModal(u) }, 'Zmień hasło'),
            Admin.el('button', { type: 'button', class: 'btn small' + (u.active ? ' danger' : ''),
              onclick: (e) => toggleActive(u, e.currentTarget) }, u.active ? 'Dezaktywuj' : 'Aktywuj')))));
        listBody.appendChild(Admin.el('table', { class: 't' },
          Admin.el('thead', null, Admin.el('tr', null,
            Admin.el('th', null, 'Login'), Admin.el('th', null, 'Status'), Admin.el('th', null, 'Utworzono'),
            Admin.el('th', null, 'Ostatnie logowanie'), Admin.el('th', null, 'Akcje'))),
          Admin.el('tbody', null, rows)));
      }

      async function load() {
        try {
          const data = await Admin.api('GET', '/admin/users');
          renderList(Array.isArray(data.users) ? data.users : []);
        } catch (e) {
          Admin.clear(listBody);
          listBody.appendChild(Admin.el('p', { class: 'error' }, Admin.errorText(e)));
        }
      }

      // ── dodawanie konta ──────────────────────────────────────────────
      const loginInput = Admin.el('input', { type: 'text', name: 'login', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, maxlength: 40 });
      const newPass = passwordField('Hasło (min. 12 znaków)', 'newPassword');
      const newPass2 = passwordField('Powtórz hasło', 'newPassword2');
      const addErr = Admin.el('p', { class: 'error', role: 'alert' });
      const addBtn = Admin.el('button', { type: 'submit', class: 'btn primary' }, 'Dodaj konto');

      const addForm = Admin.el('form', {
        class: 'card', novalidate: true,
        onsubmit: async (e) => {
          e.preventDefault();
          const login = loginInput.value.trim();
          const pw = newPass.input.value;
          const pw2 = newPass2.input.value;
          if (!LOGIN_RE.test(login)) { addErr.textContent = 'Login: 3–40 znaków — litery, cyfry, kropka, podkreślenie lub myślnik'; return; }
          const err = passwordError(pw, pw2);
          if (err) { addErr.textContent = err; return; }
          addErr.textContent = '';
          await Admin.busy(addBtn, async () => {
            try {
              await Admin.api('POST', '/admin/users', { login, password: pw });
              loginInput.value = '';
              Admin.toast('Konto utworzone', 'ok');
              await load();
            } finally {
              newPass.input.value = '';
              newPass2.input.value = '';
            }
          });
        },
      },
        Admin.el('h3', null, 'Dodaj konto'),
        Admin.el('div', { class: 'form-grid' },
          Admin.el('label', { class: 'field' }, Admin.el('span', null, 'Login (3–40 znaków: litery, cyfry, . _ -)'), loginInput),
          newPass.field,
          newPass2.field),
        addErr,
        Admin.el('div', { class: 'row end' }, addBtn));

      container.appendChild(info);
      container.appendChild(listCard);
      container.appendChild(addForm);
      await load();
    },
  });
})();
