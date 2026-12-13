/* =====================================================================
   NEXUS – settings.js
   User preferences: display name, profile picture, theme, accent colour,
   base colour, time zone, quote source, timer sound, notifications,
   account (log out) and "reset everything".
   All preferences are saved as ONE object under the "settings" key.
   ===================================================================== */

const Settings = (() => {
  const DEFAULTS = {
    displayName: 'Friend',
    theme: 'light',        // 'light' | 'dark' | 'system'
    accent: '#4F46E5',
    baseColor: '#1E1B4B',  // the deep "frame" colour (sidebar, hero, avatar)
    timezone: DEFAULT_TIMEZONE,
    timezoneLabel: 'Kuala Lumpur, Malaysia',
    quoteSource: 'all',    // 'all' | 'mine'
    sound: true,
    sidebarCollapsed: false,
  };

  const ACCENTS = [
    { name: 'Indigo', value: '#4F46E5' },
    { name: 'Deep Indigo', value: '#3730A3' },
    { name: 'Violet', value: '#7C3AED' },
    { name: 'Ocean', value: '#0284C7' },
    { name: 'Emerald', value: '#059669' },
    { name: 'Rose', value: '#E11D48' },
    { name: 'Amber', value: '#D97706' },
  ];

  // Base colours are all DARK on purpose: the sidebar and hero use white text.
  const BASES = [
    { name: 'Navy', value: '#1E1B4B' },
    { name: 'Midnight', value: '#0F172A' },
    { name: 'Graphite', value: '#18181B' },
    { name: 'Ocean', value: '#082F49' },
    { name: 'Forest', value: '#052E16' },
    { name: 'Plum', value: '#3B0764' },
    { name: 'Wine', value: '#4C0519' },
  ];

  // Loaded in init() – after Api.connect() has refreshed the cache from MySQL.
  let state = { ...DEFAULTS };
  const root = document.documentElement;
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const HEX_RE = /^#[0-9a-f]{6}$/i;

  /* ----------------------------- Public API ---------------------------- */
  const get = (key) => state[key];

  /**
   * Update one or more settings, persist them, re-apply the UI and
   * broadcast the change so other widgets can react.
   */
  function set(patch) {
    state = { ...state, ...patch };
    Storage.set('settings', state);
    Api.saveSettings(patch); // save to MySQL (debounced)
    apply();
    Bus.emit('settings:change', { ...state });
  }

  /* ------------------------------ Colour maths ------------------------- */
  const toRGB = (hex) => hex.replace('#', '').match(/.{2}/g).map((h) => parseInt(h, 16));
  const toHex = (rgb) => '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('').toUpperCase();

  /**
   * Relative luminance (WCAG formula): 0 = black, 1 = white. Lets us pick
   * black or white text on top of ANY colour the user chooses.
   */
  function luminance(hex) {
    const [r, g, b] = toRGB(hex).map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  /**
   * The sidebar uses white and light-grey text, so the base colour must stay
   * dark. If the user picks something bright (e.g. yellow), we keep its HUE
   * but scale it towards black until it is dark enough (luminance ≤ 0.06,
   * which gives the muted sidebar text a contrast ratio of about 4.5:1).
   */
  const MAX_BASE_LUMINANCE = 0.06;
  function darkenForBase(hex) {
    let rgb = toRGB(hex);
    while (luminance(toHex(rgb)) > MAX_BASE_LUMINANCE) rgb = rgb.map((c) => c * 0.92);
    return toHex(rgb);
  }

  /* ------------------------------ Applying ----------------------------- */
  function resolvedTheme() {
    if (state.theme === 'system') return systemDark.matches ? 'dark' : 'light';
    return state.theme;
  }

  function applyTheme() {
    root.dataset.theme = resolvedTheme();
    markActive('#settingTheme [data-theme-value]', (btn) => btn.dataset.themeValue === state.theme);
  }

  /** Toggle .is-active / aria-checked on a group of radio-like buttons. */
  function markActive(selector, isActive) {
    $$(selector).forEach((el) => {
      const active = isActive(el);
      el.classList.toggle('is-active', active);
      el.setAttribute('aria-checked', String(active));
    });
  }

  /** Shared logic for the two colour rows (accent + base). */
  function applySwatchRow(swatchSel, pickerLabel, pickerInput, value, presets) {
    const isPreset = presets.some((p) => p.value.toLowerCase() === value.toLowerCase());
    markActive(`${swatchSel} .swatch`, (sw) => sw.dataset.color.toLowerCase() === value.toLowerCase());
    pickerLabel?.classList.toggle('is-active', !isPreset);
    if (pickerInput && document.activeElement !== pickerInput) pickerInput.value = value.toLowerCase();
  }

  function applyAccent() {
    const accent = HEX_RE.test(state.accent) ? state.accent : DEFAULTS.accent;
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--on-accent', luminance(accent) > 0.55 ? '#0F172A' : '#FFFFFF');
    $('meta[name="theme-color"]')?.setAttribute('content', accent);
    applySwatchRow('#accentSwatches', $('#accentSwatches + .color-picker'), $('#accentCustom'), accent, ACCENTS);
  }

  function applyBase() {
    const base = HEX_RE.test(state.baseColor) ? state.baseColor : DEFAULTS.baseColor;
    // One variable – base.css derives --c-navy and --sidebar-bg from it
    root.style.setProperty('--base', base);
    applySwatchRow('#baseSwatches', $('#basePicker'), $('#baseCustom'), base, BASES);
  }

  function initials(name) {
    return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'N';
  }

  function applyName() {
    const name = state.displayName || DEFAULTS.displayName;
    $$('[data-username]').forEach((el) => { el.textContent = name; });
    const input = $('#settingName');
    if (input && document.activeElement !== input) input.value = state.displayName;
  }

  /**
   * Profile picture. With an account the image lives on the server
   * (account.avatarUrl); in browser-only mode it is a small data: URL
   * kept in LocalStorage. Without a picture we show the initials.
   */
  function avatarUrl() {
    return Api.isServer ? Storage.get('account')?.avatarUrl || null : Storage.get('localAvatar', null);
  }

  function applyAvatar() {
    const url = avatarUrl();
    const text = initials(state.displayName || DEFAULTS.displayName);
    $$('[data-avatar]').forEach((el) => {
      el.textContent = text; // still there for screen readers / if the image fails
      el.classList.toggle('has-image', Boolean(url));
      el.style.backgroundImage = url ? `url("${url}")` : '';
    });
    const remove = $('#avatarRemove');
    if (remove) remove.hidden = !url;
  }

  function applyTimezone() {
    // utils.js owns the actual time zone; this keeps it in step with settings
    if (!isValidTimezone(state.timezone)) state.timezone = DEFAULTS.timezone;
    setTimezone(state.timezone); // emits 'timezone:change' only if it changed
    const label = state.timezoneLabel || state.timezone;
    const labelEl = $('#timezoneLabel');
    if (labelEl) labelEl.textContent = label;
    const info = $('#timezoneInfo');
    if (info) info.textContent = `${state.timezone} (${gmtOffset(state.timezone)})`;
  }

  function applyQuoteSource() {
    markActive('#settingQuoteSource [data-quote-source]', (btn) => btn.dataset.quoteSource === state.quoteSource);
  }

  function applySound() {
    const sw = $('#settingSound');
    if (sw) sw.checked = state.sound;
    const btn = $('#timerSoundToggle');
    if (btn) btn.setAttribute('aria-pressed', String(state.sound));
  }

  /**
   * Change password (Settings → Account). Sends PUT /api/password.
   * The checks here only give instant feedback; the SERVER decides
   * (it also checks the current password, which only it can do).
   */
  function initPasswordForm() {
    const form = $('#passwordForm');
    const toggle = $('#passwordToggle');
    if (!form || !toggle) return;
    const errorBox = form.querySelector('.password-form__error');
    const save = $('#passwordSave');
    const field = (name) => form.elements[name];

    const open = (show) => {
      form.hidden = !show;
      toggle.setAttribute('aria-expanded', String(show));
      if (show) field('current_password').focus();
      else { form.reset(); showError(''); updateRules(); }
    };

    function showError(message, name) {
      form.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
      errorBox.textContent = message;
      errorBox.hidden = !message;
      if (name && field(name)) { field(name).classList.add('is-invalid'); field(name).focus(); }
    }

    // Same rules as the server: Password::min(8)->letters()->numbers() + confirmed
    function rules() {
      const pw = field('password').value;
      return {
        length: pw.length >= 8,
        letter: /\p{L}/u.test(pw),
        number: /\d/.test(pw),
        match: pw !== '' && pw === field('password_confirmation').value,
      };
    }
    function updateRules() {
      const r = rules();
      form.querySelectorAll('[data-rule]').forEach((li) => li.classList.toggle('is-ok', r[li.dataset.rule]));
    }

    toggle.addEventListener('click', () => open(form.hidden));
    $('#passwordCancel').addEventListener('click', () => open(false));
    $('#passwordShow').addEventListener('change', (e) => {
      ['current_password', 'password', 'password_confirmation'].forEach((n) => { field(n).type = e.target.checked ? 'text' : 'password'; });
    });
    form.addEventListener('input', (e) => {
      updateRules();
      e.target.classList.remove('is-invalid');
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = rules();
      if (!field('current_password').value) return showError('Please enter your current password.', 'current_password');
      if (!r.length || !r.letter || !r.number) return showError('The new password needs 8+ characters with a letter and a number.', 'password');
      if (!r.match) return showError('The two new passwords do not match.', 'password_confirmation');

      save.disabled = true;
      const label = save.innerHTML;
      save.textContent = 'Saving…'; // checking two bcrypt hashes takes about a second
      showError('');
      try {
        await Api.request('password', { method: 'PUT', body: Object.fromEntries(new FormData(form)) });
        open(false);
        toast('Password changed. Other devices were logged out.', 'success', 4000);
      } catch (err) {
        if (err.status === 401) return location.replace('/login');
        const message = err.status === 429 ? 'Too many attempts. Please wait a minute and try again.'
          : err.status ? err.message : 'Cannot reach the server. Please try again.';
        showError(message, err.field === 'password' && /match/.test(message) ? 'password_confirmation' : err.field);
      } finally {
        save.disabled = false;
        save.innerHTML = label;
      }
    });
  }

  /** Account row + log-out buttons only make sense when logged in on the server. */
  function applyAccount() {
    const account = Api.isServer ? Storage.get('account') : null;
    $$('[data-server-only]').forEach((el) => { el.hidden = !account; });
    if (!account) return;
    $('#accountUsername').textContent = '@' + account.username;
    $('#accountEmail').textContent = account.email;
  }

  function apply() {
    applyTheme();
    applyAccent();
    applyBase();
    applyName();
    applyAvatar();
    applyTimezone();
    applyQuoteSource();
    applySound();
    applyAccount();
    root.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
  }

  /* ----------------------------- Time zone ------------------------------ */
  /** Called by the clock's place search and the "Use device" button. */
  function changeTimezone(timezone, label) {
    if (!isValidTimezone(timezone)) {
      toast('That time zone is not supported by your browser', 'error');
      return;
    }
    set({ timezone, timezoneLabel: label.slice(0, 150) });
    toast(`Time zone set to ${label} (${gmtOffset(timezone)})`, 'success');
  }

  /** "Asia/Kuala_Lumpur" → "Kuala Lumpur" */
  const cityFromZone = (tz) => tz.split('/').pop().replace(/_/g, ' ');

  /* ---------------------------- Profile picture -------------------------- */
  const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

  /**
   * Browser-only mode: shrink the image to a 256×256 centre-cropped square
   * with <canvas> (a phone photo can be 5 MB; LocalStorage holds ~5 MB total).
   */
  function resizeToDataURL(file, size = 256) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(
          img,
          (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, // source square (centre)
          0, 0, size, size,                                                          // destination
        );
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/webp', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a readable image')); };
      img.src = url;
    });
  }

  async function uploadAvatar(file) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      toast('Please choose a JPG, PNG, WebP or GIF image', 'error');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast('That image is larger than 5 MB', 'error');
      return;
    }
    const label = $('label[for="avatarInput"]');
    label.classList.add('is-loading');
    try {
      if (Api.isServer) {
        const form = new FormData();
        form.append('avatar', file);
        const url = await Api.uploadAvatar(form);
        Storage.set('account', { ...Storage.get('account'), avatarUrl: url });
      } else {
        Storage.set('localAvatar', await resizeToDataURL(file));
      }
      applyAvatar();
      toast('Profile picture updated', 'success');
    } catch (err) {
      toast(`Upload failed: ${err.message}`, 'error');
    } finally {
      label.classList.remove('is-loading');
    }
  }

  async function removeAvatar() {
    try {
      if (Api.isServer) {
        await Api.removeAvatar();
        Storage.set('account', { ...Storage.get('account'), avatarUrl: null });
      } else {
        Storage.remove('localAvatar');
      }
      applyAvatar();
      toast('Profile picture removed', 'info');
    } catch (err) {
      toast(`Could not remove picture: ${err.message}`, 'error');
    }
  }

  /* ---------------------------- Notifications --------------------------- */
  function updateNotifyStatus() {
    const btn = $('#notifyBtn');
    const text = $('#notifyStatus');
    if (!btn || !text) return;
    if (!('Notification' in window)) {
      text.textContent = 'Your browser does not support desktop notifications.';
      btn.disabled = true;
      return;
    }
    const perm = Notification.permission;
    btn.disabled = perm !== 'default';
    btn.lastChild.textContent = perm === 'granted' ? 'Enabled' : perm === 'denied' ? 'Blocked' : 'Enable';
    if (perm === 'denied') text.textContent = 'Notifications are blocked. Allow them in your browser\'s site settings.';
    if (perm === 'granted') text.textContent = 'You will be notified when the timer ends in another tab.';
  }

  /* ------------------------------ UI binding ---------------------------- */
  function renderSwatches(wrap, presets) {
    wrap.innerHTML = presets.map((a) => `
      <button type="button" class="swatch" role="radio" data-color="${a.value}"
        style="--swatch:${a.value}" title="${a.name}" aria-label="${a.name}"></button>`).join('');
  }

  function bindUI() {
    // Display name – live update while typing, confirm on blur/enter
    const nameInput = $('#settingName');
    nameInput.addEventListener('input', () => {
      set({ displayName: nameInput.value.trim() || DEFAULTS.displayName });
    });
    nameInput.addEventListener('change', () => {
      if (!nameInput.value.trim()) nameInput.value = DEFAULTS.displayName;
      toast('Name updated', 'success');
    });

    // Profile picture
    const avatarInput = $('#avatarInput');
    avatarInput.addEventListener('change', () => {
      const file = avatarInput.files[0];
      avatarInput.value = ''; // so picking the same file again still fires "change"
      if (file) uploadAvatar(file);
    });
    $('#avatarRemove').addEventListener('click', removeAvatar);

    // Theme segmented control
    $('#settingTheme').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-theme-value]');
      if (btn) set({ theme: btn.dataset.themeValue });
    });

    // Quick toggle in the top bar flips between light and dark
    $('#themeToggle').addEventListener('click', () => {
      set({ theme: resolvedTheme() === 'dark' ? 'light' : 'dark' });
    });

    // Follow OS theme changes when "System" is selected
    systemDark.addEventListener('change', () => {
      if (state.theme === 'system') applyTheme();
    });

    // Accent colour
    $('#accentSwatches').addEventListener('click', (e) => {
      const sw = e.target.closest('.swatch');
      if (sw) set({ accent: sw.dataset.color });
    });
    $('#accentCustom').addEventListener('input', (e) => set({ accent: e.target.value }));

    // Base colour – presets are already dark; custom picks get darkened.
    $('#baseSwatches').addEventListener('click', (e) => {
      const sw = e.target.closest('.swatch');
      if (sw) set({ baseColor: sw.dataset.color });
    });
    const baseCustom = $('#baseCustom');
    // "input" fires continuously while dragging: preview only (no save)
    baseCustom.addEventListener('input', () => {
      root.style.setProperty('--base', darkenForBase(baseCustom.value));
    });
    // "change" fires once when the picker closes: save
    baseCustom.addEventListener('change', () => {
      const chosen = baseCustom.value.toUpperCase();
      const used = darkenForBase(chosen);
      baseCustom.blur();
      set({ baseColor: used });
      if (used !== chosen) toast(`Darkened to ${used} so the sidebar text stays readable`, 'info', 3500);
    });

    // Time zone
    $('#timezoneChange').addEventListener('click', () => Clock.openSearch());
    $('#timezoneDevice').addEventListener('click', () => {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      changeTimezone(tz, `${cityFromZone(tz)} (this device)`);
    });

    // Quote source
    $('#settingQuoteSource').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-quote-source]');
      if (btn) set({ quoteSource: btn.dataset.quoteSource });
    });

    // Sound
    $('#settingSound').addEventListener('change', (e) => set({ sound: e.target.checked }));
    $('#timerSoundToggle').addEventListener('click', () => {
      set({ sound: !state.sound });
      toast(state.sound ? 'Timer sound on' : 'Timer sound muted', 'info', 1800);
    });

    // Notifications permission
    $('#notifyBtn').addEventListener('click', async () => {
      try {
        await Notification.requestPermission();
      } finally {
        updateNotifyStatus();
      }
    });

    // Welcome card name → jump to settings and focus the input
    $('#welcomeName').addEventListener('click', () => {
      location.hash = 'settings';
      setTimeout(() => nameInput.focus(), 350);
    });

    // Log out (sidebar button + settings row)
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-logout]');
      if (!btn) return;
      btn.disabled = true;
      Api.logout();
    });

    initPasswordForm();

    // Danger zone
    $('#resetAll').addEventListener('click', async () => {
      const where = Api.isServer ? 'from your account in the database and this browser' : 'on this device';
      const ok = window.confirm(`Reset NEXUS? This permanently deletes all tasks, events, links, quotes, uploaded audio, your profile picture and preferences ${where}. Your account itself is kept.`);
      if (!ok) return;
      if (Api.isServer) {
        try {
          await Api.request('reset', { method: 'POST', body: { confirm: 'RESET' } });
        } catch (err) {
          toast(`Reset failed: ${err.message}`, 'error');
          return; // don't wipe the browser copy if the database still has the data
        }
      }
      Storage.clearAll();
      if (typeof MusicDB !== 'undefined') {
        try { await MusicDB.clear(); } catch { /* ignore */ }
      }
      location.hash = '';
      location.reload();
    });
  }

  function init() {
    const saved = Storage.get('settings', {});
    // Before accounts existed this field was called "username"
    if (saved.displayName === undefined && saved.username) saved.displayName = saved.username;
    delete saved.username;
    state = { ...DEFAULTS, ...saved };

    renderSwatches($('#accentSwatches'), ACCENTS);
    renderSwatches($('#baseSwatches'), BASES);
    bindUI();
    apply();
    updateNotifyStatus();
  }

  return { init, get, set, changeTimezone, updateNotifyStatus };
})();

registerModule('settings', Settings);
