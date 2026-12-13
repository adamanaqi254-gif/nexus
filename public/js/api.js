/* =====================================================================
   NEXUS – api.js
   Connects the dashboard to the MySQL database through the Laravel API.

   ARCHITECTURE: "local cache + server source of truth"
   ┌──────────┐  fetch()  ┌──────────────┐ Eloquent ┌──────────────┐
   │ Browser  │ ────────▶ │ /api/…       │ ───────▶ │ MySQL        │
   │ widgets  │ ◀──────── │ (Laravel)    │ ◀─────── │ nexus        │
   └──────────┘   JSON    └──────────────┘          └──────────────┘
        │
        └── LocalStorage = fast local copy (cache) + offline fallback

   1. On page load, connect() checks WHO is logged in (session cookie).
      Not logged in → redirect to /login.
   2. It downloads everything for that user in ONE request and writes it
      into LocalStorage. Widgets keep reading LocalStorage like before.
   3. When you change something, the widget updates the screen instantly
      ("optimistic update") and calls Api.send() to save it in MySQL.
   4. Writes go through a QUEUE so they reach the server in order.
   5. If the server can't be reached, the app keeps working locally and
      marks the data "dirty"; it is uploaded once the server is back.
   6. The cache remembers its OWNER. If a different user logs in on the
      same browser, the old user's cached data is wiped first – it must
      never be shown to, or uploaded into, someone else's account.
   ===================================================================== */

const Api = (() => {
  const BASE = '/api/';
  // Laravel's CSRF token, printed into the page by Blade (<meta name="csrf-token">)
  const CSRF = document.querySelector('meta[name="csrf-token"]')?.content || '';
  const TIMEOUT_MS = 8000;

  let mode = 'local';            // 'server' = MySQL connected, 'local' = browser only
  let queue = Promise.resolve(); // chain of pending writes
  let pending = 0;
  let warnedOffline = false;
  let serverState = { tracks: [], limits: { maxUploadBytes: 0 } };

  /* ----------------------------- Status UI ----------------------------- */
  const STATUS_TEXT = {
    synced: 'Synced to MySQL',
    saving: 'Saving…',
    offline: 'Offline · saved locally',
    local: 'Saved in this browser',
  };

  function setStatus(status) {
    $$('[data-sync-status]').forEach((el) => {
      el.dataset.state = status;
      el.querySelector('span').textContent = STATUS_TEXT[status];
    });
    const detail = $('#storageStatus');
    if (detail) {
      detail.textContent = {
        synced: 'Connected · your data is stored in the MySQL database “nexus”.',
        saving: 'Saving changes to MySQL…',
        offline: 'Database unreachable · changes are kept in this browser and will sync automatically.',
        local: 'Browser only (LocalStorage). Open the app through Herd to use your account and the database.',
      }[status];
    }
  }

  /* ------------------------------ Requests ----------------------------- */

  /** Send the user to the login page (used when the session has expired). */
  function goToLogin() {
    location.replace('/login');
  }

  /**
   * Low-level request with a timeout. Throws an Error with .status (and
   * .field for form errors) when the server answers with an error code.
   */
  async function request(path, { method = 'GET', body, form } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS * (form ? 8 : 1)); // uploads get longer
    try {
      const headers = {
        'X-CSRF-TOKEN': CSRF,         // Laravel rejects writes without it (HTTP 419)
        Accept: 'application/json',   // ask Laravel for JSON errors, not HTML pages / redirects
      };
      if (body) headers['Content-Type'] = 'application/json';
      const res = await fetch(BASE + path, {
        method,
        signal: controller.signal,
        credentials: 'same-origin', // send the session cookie
        headers,
        body: form || (body ? JSON.stringify(body) : undefined),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Laravel errors: { message, errors: { field: ["…"] } } (422 = validation failed)
        const field = data.errors ? Object.keys(data.errors)[0] : undefined;
        const err = new Error((field && data.errors[field][0]) || data.message || `Server error (${res.status})`);
        err.status = res.status;
        err.field = field;
        if (res.status === 419) location.reload(); // CSRF token / session expired → reload gets a fresh page
        if (res.status === 403 && /verified/i.test(data.message || '')) location.replace('/verify-email');
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Put a request at the end of the write queue. */
  function enqueue(task) {
    pending++;
    setStatus('saving');
    const job = queue.then(task);
    queue = job.catch(() => {}); // a failed write must not block the ones after it
    return job.finally(() => {
      pending--;
      if (!pending) setStatus(Storage.get('syncDirty') ? 'offline' : 'synced');
    });
  }

  function markDirty() {
    if (Storage.get('dbLinked')) Storage.set('syncDirty', true);
  }

  /**
   * Save a change in MySQL in the background ("fire and forget").
   * The UI has already been updated, so failures are reported but not thrown.
   */
  function send(method, path, body) {
    if (mode !== 'server') {
      markDirty(); // offline change → upload the browser's copy later
      return Promise.resolve(null);
    }
    return enqueue(() => request(path, { method, body })).catch((err) => {
      if (err.status === 401) return goToLogin(); // session expired
      console.warn('[Api]', method, path, err);
      markDirty();
      setStatus('offline'); // set AFTER marking dirty (enqueue's finally already ran)
      scheduleResync();
      if (err.status && err.status < 500) {
        toast(`Not saved to database: ${err.message}`, 'error');
      } else if (!warnedOffline) {
        warnedOffline = true;
        toast('Can\'t reach the database. Changes are kept in this browser and will sync later.', 'error', 5000);
      }
      return null;
    });
  }

  /**
   * Automatic recovery: while there are unsaved changes, retry every 30s
   * (and immediately when the browser reports it's back online) by
   * uploading the browser's copy with /api/import in "replace" mode.
   */
  let resyncTimer = 0;
  function scheduleResync(delay = 30000) {
    clearTimeout(resyncTimer);
    resyncTimer = setTimeout(resync, delay);
  }

  async function resync() {
    if (mode !== 'server' || !Storage.get('syncDirty')) return;
    try {
      await enqueue(() => request('import', { method: 'POST', body: { mode: 'replace', ...localSnapshot() } }));
      Storage.remove('syncDirty');
      warnedOffline = false;
      setStatus('synced');
      toast('Back online · changes saved to MySQL', 'success');
    } catch {
      setStatus('offline');
      scheduleResync();
    }
  }

  window.addEventListener('online', () => scheduleResync(500));

  /**
   * Settings change on every keystroke (e.g. typing your name), so we
   * DEBOUNCE: collect changes and send one request 500ms after typing stops.
   */
  let settingsPatch = {};
  let settingsTimer = 0;
  function saveSettings(patch) {
    Object.assign(settingsPatch, patch);
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      const body = settingsPatch;
      settingsPatch = {};
      send('PATCH', 'settings', body);
    }, 500);
  }

  /** Upload an audio file (awaited, because the player needs the result). */
  function uploadTrack(formData) {
    return enqueue(() => request('tracks', { method: 'POST', form: formData }));
  }

  /** Upload or remove the profile picture. Resolves with the new avatar URL (or null). */
  function uploadAvatar(formData) {
    return enqueue(() => request('avatar', { method: 'POST', form: formData })).then((r) => r.avatarUrl);
  }
  function removeAvatar() {
    return enqueue(() => request('avatar', { method: 'DELETE' })).then(() => null);
  }

  /** Background images. slot = 'banner' | 'music'. Resolves with the new URL (or null). */
  function uploadBackground(slot, formData) {
    return enqueue(() => request(`background/${slot}`, { method: 'POST', form: formData })).then((r) => r.url);
  }
  function removeBackground(slot) {
    return enqueue(() => request(`background/${slot}`, { method: 'DELETE' })).then(() => null);
  }

  /* ------------------------------ Account ------------------------------ */

  /** Wipe everything this browser cached for the current user. */
  async function clearUserCache() {
    Storage.clearAll();
    if (typeof MusicDB !== 'undefined') {
      try { await MusicDB.clear(); } catch { /* ignore */ }
    }
  }

  async function logout() {
    try {
      // /logout is a normal Laravel route (not under /api/)
      await fetch('/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-TOKEN': CSRF } });
    } catch { /* even if the request fails, forget the local session data */ }
    await clearUserCache(); // the next person on this computer must not see your data
    goToLogin();
  }

  /* --------------------------- Sync on start --------------------------- */

  /** Collect what this browser has saved, in the shape /api/import expects. */
  function localSnapshot() {
    const s = Storage.get('settings');
    const snapshot = {
      settings: s ? {
        displayName: s.displayName ?? s.username, // "username" = name used before accounts existed
        theme: s.theme,
        accent: s.accent,
        baseColor: s.baseColor,
        timezone: s.timezone,
        timezoneLabel: s.timezoneLabel,
        quoteSource: s.quoteSource,
        sound: s.sound,
        sidebarCollapsed: s.sidebarCollapsed,
      } : undefined,
      weatherLocation: Storage.get('weatherLocation') ?? undefined,
      tasks: Storage.get('tasks') ?? undefined,
      events: Storage.get('events') ?? undefined,
      links: Storage.get('links') ?? undefined,
      quotes: Storage.get('quotes') ?? undefined,
      focus: Storage.get('focusStats') ?? undefined,
    };
    if (snapshot.settings) {
      // Drop undefined keys so the server doesn't receive empty values
      Object.keys(snapshot.settings).forEach((k) => snapshot.settings[k] === undefined && delete snapshot.settings[k]);
    }
    const hasData = Object.values(snapshot).some((v) => v !== undefined);
    return hasData ? snapshot : null;
  }

  /** Write the server's data into the LocalStorage cache the widgets read from. */
  function writeCache(state) {
    Storage.set('account', state.account);
    Storage.set('settings', { ...Storage.get('settings', {}), ...state.settings });
    Storage.set('weatherLocation', state.weatherLocation);
    Storage.set('tasks', state.tasks);
    Storage.set('events', state.events);
    Storage.set('links', state.links);
    Storage.set('quotes', state.quotes);
    Storage.set('focusStats', { date: todayKey(), sessions: state.focusToday });
  }

  /**
   * Called once by app.js BEFORE the widgets start.
   * @returns {Promise<boolean>} true when connected to MySQL
   */
  async function connect() {
    // Opening index.html directly (file://) has no PHP server behind it
    if (location.protocol === 'file:') {
      setStatus('local');
      return false;
    }

    // 1. Who is logged in?
    let account;
    try {
      account = (await request('me')).account;
    } catch (err) {
      if (err.status === 401) {
        goToLogin();
        return new Promise(() => {}); // never resolves: the page is leaving
      }
      // Server unreachable: keep working with the cached data of the last user
      console.warn('[Api] Working offline:', err);
      mode = 'local';
      setStatus(Storage.get('dbLinked') ? 'offline' : 'local');
      return false;
    }

    // 2. Cached data from a DIFFERENT user? Throw it away before anything else.
    const owner = Storage.get('cacheOwner');
    if (owner && owner !== account.id) await clearUserCache();
    Storage.set('cacheOwner', account.id);

    try {
      const snapshot = localSnapshot();
      if (!Storage.get('dbLinked')) {
        // First connection from this browser: merge what it already had
        if (snapshot) {
          const result = await request('import', { method: 'POST', body: { mode: 'merge', ...snapshot } });
          const n = result.imported;
          if (n.tasks + n.events + n.links > 0) {
            setTimeout(() => toast(`Moved ${n.tasks} tasks, ${n.events} events and ${n.links} links into your account`, 'success', 5000), 800);
          }
        }
        Storage.set('dbLinked', true);
      } else if (Storage.get('syncDirty') && snapshot) {
        // Changes were made while offline: the browser's copy is newest
        await request('import', { method: 'POST', body: { mode: 'replace', ...snapshot } });
        setTimeout(() => toast('Offline changes synced to MySQL', 'success'), 800);
      }
      Storage.remove('syncDirty');

      // 3. Download everything for this user
      serverState = await request(`state?today=${todayKey()}`);
      writeCache(serverState);
      mode = 'server';
      setStatus('synced');
      return true;
    } catch (err) {
      if (err.status === 401) {
        goToLogin();
        return new Promise(() => {});
      }
      console.warn('[Api] Working offline:', err);
      mode = 'local';
      setStatus('offline');
      return false;
    }
  }

  return {
    connect,
    send,
    saveSettings,
    uploadTrack,
    uploadAvatar,
    removeAvatar,
    uploadBackground,
    removeBackground,
    logout,
    request,
    get isServer() { return mode === 'server'; },
    get hasAccount() { return Boolean(Storage.get('account')); },
    get tracks() { return serverState.tracks || []; },
    get maxUploadBytes() { return serverState.limits?.maxUploadBytes || 0; },
  };
})();
