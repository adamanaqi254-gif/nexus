/* =====================================================================
   NEXUS – music-db.js
   Stores audio files the user uploads, and cached album art, in IndexedDB.

   WHY NOT LOCALSTORAGE?
   localStorage holds ~5 MB of TEXT only. A single song is often 5–10 MB
   of binary data. IndexedDB is the browser's built-in database: it can
   store Blobs/Files directly and has a much larger quota.

   IndexedDB's API is callback-based, so we wrap it in Promises to be
   able to use async/await everywhere else.
   ===================================================================== */

const MusicDB = (() => {
  const DB_NAME = 'nexus-music';
  const TRACKS = 'tracks'; // browser-only uploads: { id, title, artist, blob, addedAt }
  const ART = 'art';       // album art cache: { id: trackId, blob } – blob is null if the song has none
  // Version 2 added the "art" store. Raising the number makes the browser
  // run onupgradeneeded once for people who already have version 1.
  const VERSION = 2;
  let dbPromise = null;

  /** Open (and on first run / after an upgrade, create) the database. */
  function open() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB is not available'));
    dbPromise ||= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, VERSION);
      // Runs only when the database is created or VERSION increases
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(TRACKS)) db.createObjectStore(TRACKS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(ART)) db.createObjectStore(ART, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  }

  /**
   * Run one operation inside a transaction and resolve with its result
   * once the transaction has fully completed (i.e. the data is saved).
   */
  async function run(store, mode, operation) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = operation(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });
  }

  return {
    getAll: () => run(TRACKS, 'readonly', (s) => s.getAll()),
    put: (track) => run(TRACKS, 'readwrite', (s) => s.put(track)),
    remove: (id) => Promise.all([
      run(TRACKS, 'readwrite', (s) => s.delete(id)),
      run(ART, 'readwrite', (s) => s.delete(id)),
    ]),
    clear: () => Promise.all([
      run(TRACKS, 'readwrite', (s) => s.clear()),
      run(ART, 'readwrite', (s) => s.clear()),
    ]),
    art: {
      get: (id) => run(ART, 'readonly', (s) => s.get(id)),
      put: (id, blob) => run(ART, 'readwrite', (s) => s.put({ id, blob })),
      remove: (id) => run(ART, 'readwrite', (s) => s.delete(id)),
    },
  };
})();
