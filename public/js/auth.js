/* =====================================================================
   NEXUS – auth.js (Laravel version)
   Login, sign-up, verify-email and password-reset pages.

   PROGRESSIVE ENHANCEMENT: the forms are normal HTML forms that POST to
   Laravel, which validates them and sends the page back with errors.
   They work even if this file fails to load. JavaScript only adds:
     - show / hide password
     - password strength meter
     - OTP box: digits only, submits by itself after 6 digits
     - "Send a new code" countdown
     - a loading state, so a form can't be submitted twice
   The SERVER is always the one that decides; nothing here is security.
   ===================================================================== */

(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const icons = () => window.lucide?.createIcons();

  /* Reuse the user's theme/accent cached by the dashboard, so these pages feel like "their" NEXUS */
  try {
    const s = JSON.parse(localStorage.getItem('nexus:settings') || '{}');
    const root = document.documentElement;
    if (s.theme === 'dark' || s.theme === 'light') root.dataset.theme = s.theme;
    if (s.accent) root.style.setProperty('--accent', s.accent);
    if (s.baseColor) root.style.setProperty('--base', s.baseColor);
  } catch { /* storage blocked – keep defaults */ }

  /* --------------------------- Show password -------------------------- */
  document.addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle-password]');
    if (!toggle) return;
    const input = toggle.parentElement.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    toggle.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}"></i>`;
    icons();
    input.focus();
  });

  /* Typing in a field clears the server's error message for that field */
  document.addEventListener('input', (e) => {
    const field = e.target.closest('.field.has-error');
    if (!field) return;
    field.classList.remove('has-error');
    field.querySelector('.field__error').textContent = '';
    e.target.removeAttribute('aria-invalid');
  });

  /* ------------------------- Password strength ------------------------
     Same rules as the server (Password::min(8)->letters()->numbers()). */
  $$('input[data-strength]').forEach((input) => {
    const field = input.closest('.field');
    const update = () => {
      const pw = input.value;
      const rules = { length: pw.length >= 8, letter: /\p{L}/u.test(pw), number: /\d/.test(pw) };
      $$('[data-rule]', field).forEach((li) => li.classList.toggle('is-ok', rules[li.dataset.rule]));
      let score = pw ? Object.values(rules).filter(Boolean).length : 0;
      if (score === 3 && (pw.length >= 12 || /[^A-Za-z0-9]/.test(pw))) score = 4;
      $('.strength', field).dataset.score = score;
    };
    input.addEventListener('input', update);
    update();
  });

  /* ------------------------------ OTP box ----------------------------- */
  $$('input[data-otp]').forEach((input) => {
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 6);
      input.value = digits;
      // All 6 digits typed (or pasted from the email) → submit automatically.
      // Only when no other field in the form is still empty (reset page also needs a password).
      const others = [...input.form.querySelectorAll('input[required]')].filter((i) => i !== input);
      if (digits.length === 6 && others.every((i) => i.value) && !input.form.dataset.sent) input.form.requestSubmit();
    });
  });

  /* ------------------------ Resend countdown -------------------------- */
  $$('[data-resend-in]').forEach((btn) => {
    let left = Number(btn.dataset.resendIn) || 0;
    const label = btn.textContent;
    const tick = () => {
      btn.disabled = left > 0;
      btn.textContent = left > 0 ? `${label} (${left}s)` : label;
      if (left-- > 0) setTimeout(tick, 1000);
    };
    tick();
  });

  /* ------------------ Loading state (no double submit) ----------------- */
  $$('form').forEach((form) => {
    form.addEventListener('submit', (e) => {
      if (form.dataset.sent) { e.preventDefault(); return; }
      form.dataset.sent = '1';
      const btn = form.querySelector('[data-loading]');
      if (btn) {
        btn.classList.add('is-loading');
        btn.querySelector('.auth__submit-text').textContent = btn.dataset.loading;
        const icon = btn.querySelector('.lucide, i');
        if (icon) { icon.outerHTML = '<i data-lucide="loader-circle"></i>'; icons(); }
      }
    });
  });

  // Back/forward cache: a page restored from history must be usable again
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) $$('form').forEach((f) => delete f.dataset.sent);
  });

  icons();
  if (!window.lucide) window.addEventListener('load', icons);
})();
