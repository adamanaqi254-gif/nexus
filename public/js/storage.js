/* =====================================================================
   NEXUS – storage.js
   A tiny, safe wrapper around window.localStorage.

   WHY A WRAPPER?
   1. localStorage only stores STRINGS – we JSON-encode/decode for you,
      so you can save arrays and objects directly.
   2. Every key is prefixed with "nexus:" so our data never clashes with
      other apps running on the same origin (e.g. other Herd sites).
   3. localStorage can throw (private browsing, storage full, disabled).
      We catch those errors so one failure never crashes the dashboard.
   ===================================================================== */

const Storage = (() => {
  const PREFIX = 'nexus:';

  /**
   * Read a value. Returns `fallback` if the key is missing or unreadable.
   * @param {string} key
   * @param {*} fallback
   */
  function get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (err) {
      console.warn(`[Storage] Could not read "${key}"`, err);
      return fallback;
    }
  }

  /**
   * Save any JSON-serialisable value. Returns true on success.
   * @param {string} key
   * @param {*} value
   */
  function set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch (err) {
      console.warn(`[Storage] Could not save "${key}"`, err);
      return false;
    }
  }

  function remove(key) {
    try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ }
  }

  /** Remove ONLY the keys that belong to NEXUS. */
  function clearAll() {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(PREFIX))
        .forEach((k) => localStorage.removeItem(k));
    } catch { /* ignore */ }
  }

  return { get, set, remove, clearAll };
})();
