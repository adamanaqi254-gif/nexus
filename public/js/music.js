/* =====================================================================
   NEXUS – music.js
   Music player: play/pause, previous/next, seek bar, volume, shuffle,
   repeat, a playlist of generated tracks, and user-uploaded audio.

   The actual playback is done by a plain <audio> element – the browser
   handles decoding, buffering and timing. Our job is to keep the UI in
   sync with the element's events (play, pause, timeupdate, ended…).
   ===================================================================== */

const Music = (() => {
  const MAX_FILE_MB = 100;

  const el = {};
  /** @type {{id, title, artist, duration, colors, source:'builtin'|'user', blob?}[]} */
  let playlist = [];
  let index = 0;
  let isSeeking = false;
  let loadToken = 0;          // identifies the most recent load() call
  const objectURLs = new Map(); // track id → finished blob: URL
  const pendingURLs = new Map(); // track id → Promise<URL> while a track is being generated
  const artURLs = new Map();     // track id → blob: URL of its album art, or null if it has none
  const pendingArt = new Map();  // track id → Promise while its art is being read

  const prefs = { volume: 70, muted: false, shuffle: false, repeat: false, lastId: null, ...Storage.get('music', {}) };
  const savePrefs = () => Storage.set('music', prefs);
  const current = () => playlist[index];

  /* ------------------------------ Helpers ------------------------------ */

  /** "Artist - Title.mp3" → { artist, title } */
  function parseFileName(name) {
    const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    const parts = base.split(' - ');
    return parts.length > 1
      ? { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() }
      : { artist: 'Your library', title: base || 'Untitled' };
  }

  /** Paint the filled part of a range slider via a CSS variable. */
  function setFill(range) {
    const pct = ((range.value - range.min) / (range.max - range.min)) * 100;
    range.style.setProperty('--fill', `${pct}%`);
  }

  const statusFor = (track) => (track?.source === 'user' ? 'From your library' : 'Original track · royalty-free');

  function setLoading(loading, status = '') {
    el.play.classList.toggle('is-loading', loading);
    el.status.textContent = loading ? status : statusFor(current());
  }

  /* ------------------------------ Rendering ---------------------------- */
  function renderNowPlaying() {
    const track = current();
    if (!track) return;
    el.title.textContent = track.title;
    el.artist.textContent = track.artist;
    el.cover.style.setProperty('--c1', track.colors[0]);
    el.cover.style.setProperty('--c2', track.colors[1]);
    const art = artURLs.get(track.id);
    el.cover.classList.toggle('has-art', Boolean(art));
    el.cover.style.backgroundImage = art ? `url("${art}")` : '';
    el.duration.textContent = formatDuration(track.duration);
    if (!el.play.classList.contains('is-loading')) el.status.textContent = statusFor(track);
  }

  function renderPlaylist() {
    el.list.innerHTML = playlist.map((t, i) => `
      <li class="track ${i === index ? 'is-current' : ''}" data-index="${i}">
        <button type="button" class="track__play" data-action="play" aria-label="Play ${escapeHTML(t.title)}">
          <span class="track__art${artURLs.get(t.id) ? ' has-art' : ''}" style="--c1:${t.colors[0]};--c2:${t.colors[1]}${artURLs.get(t.id) ? `;background-image:url('${artURLs.get(t.id)}')` : ''}">
            <i data-lucide="${i === index && !el.audio.paused ? 'audio-lines' : 'music'}"></i>
          </span>
          <span class="track__text">
            <span class="track__title">${escapeHTML(t.title)}</span>
            <span class="track__artist">${escapeHTML(t.artist)}</span>
          </span>
        </button>
        ${t.source === 'user'
          ? `<span class="track__tag">Yours</span>
             <button type="button" class="icon-btn" data-action="remove" aria-label="Remove ${escapeHTML(t.title)}"><i data-lucide="x"></i></button>`
          : `<span class="track__tag">${formatDuration(t.duration)}</span>`}
      </li>`).join('');
    refreshIcons();
  }

  function renderPlayState() {
    const playing = !el.audio.paused;
    el.card.classList.toggle('is-playing', playing);
    el.play.classList.toggle('is-playing', playing);
    el.play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('#navMusicEq').hidden = !playing;
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    renderPlaylist();
  }

  function renderVolume() {
    const muted = prefs.muted || prefs.volume === 0;
    el.audio.volume = prefs.volume / 100;
    el.audio.muted = muted;
    el.volume.value = muted ? 0 : prefs.volume;
    el.volumeValue.textContent = `${muted ? 0 : prefs.volume}%`;
    el.mute.classList.toggle('is-muted', muted);
    el.mute.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
    setFill(el.volume);
  }

  function renderToggles() {
    el.shuffle.setAttribute('aria-pressed', String(prefs.shuffle));
    el.repeat.setAttribute('aria-pressed', String(prefs.repeat));
  }

  /* ----------------------------- Album art ------------------------------
     Songs you upload often carry a cover picture INSIDE the file
     (MP3 ID3 tag / FLAC picture block). music-tags.js digs it out.
     Reading it costs a download of the file's first part, so the result
     (picture OR "this song has none") is cached in IndexedDB and only
     read once per song, ever.
     ---------------------------------------------------------------------- */
  function artFor(track) {
    if (track.source !== 'user') return Promise.resolve(null); // built-in tracks have no file
    if (artURLs.has(track.id)) return Promise.resolve(artURLs.get(track.id));
    if (!pendingArt.has(track.id)) {
      const job = (async () => {
        let cached;
        try { cached = await MusicDB.art.get(track.id); } catch { /* no IndexedDB: just read it */ }
        let blob = cached ? cached.blob : undefined;
        if (blob === undefined) {
          blob = await MusicTags.readCover(track.blob || track.url);
          MusicDB.art.put(track.id, blob).catch(() => {});
        }
        const url = blob ? URL.createObjectURL(blob) : null;
        artURLs.set(track.id, url);
        return url;
      })().finally(() => pendingArt.delete(track.id));
      pendingArt.set(track.id, job);
    }
    return pendingArt.get(track.id);
  }

  /** Load the art of every uploaded song, one at a time, then redraw. */
  async function loadAllArt() {
    for (const track of playlist.filter((t) => t.source === 'user' && !artURLs.has(t.id))) {
      const url = await artFor(track);
      if (!url || !playlist.includes(track)) continue; // no picture, or removed meanwhile
      renderPlaylist();
      if (track === current()) { renderNowPlaying(); updateMediaSession(); }
    }
  }

  function forgetArt(id) {
    if (artURLs.get(id)) URL.revokeObjectURL(artURLs.get(id));
    artURLs.delete(id);
    MusicDB.art.remove(id).catch(() => {});
  }

  /* ------------------------------ Playback ----------------------------- */

  /**
   * Get a playable URL for a track, generating built-in tracks on first use.
   * We cache the PROMISE while generating, so if the background pre-render
   * and a click ask for the same track, it is only generated once.
   */
  function urlFor(track) {
    if (track.url) return Promise.resolve(track.url); // uploaded to the server: play it from /storage/audio/
    if (objectURLs.has(track.id)) return Promise.resolve(objectURLs.get(track.id));
    if (!pendingURLs.has(track.id)) {
      const job = (async () => {
        const blob = track.source === 'user' ? track.blob : await MusicSynth.generate(track.id);
        const url = URL.createObjectURL(blob);
        objectURLs.set(track.id, url);
        return url;
      })().finally(() => pendingURLs.delete(track.id));
      pendingURLs.set(track.id, job);
    }
    return pendingURLs.get(track.id);
  }

  /** Prepare the selected track in the background once the page is idle. */
  function prerenderCurrent() {
    const run = () => { if (current()) urlFor(current()).catch(() => { /* will retry on play */ }); };
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 4000 });
    else setTimeout(run, 2000);
  }

  /**
   * Switch to the track at position i.
   * A "token" protects against race conditions: if the user clicks
   * another track while this one is still generating, the older load
   * is ignored when it finishes.
   */
  async function load(i, autoplay = true) {
    if (!playlist.length) return;
    index = (i + playlist.length) % playlist.length;
    const track = current();
    const token = ++loadToken;

    prefs.lastId = track.id;
    savePrefs();
    el.audio.pause();
    el.seek.value = 0;
    setFill(el.seek);
    el.currentTime.textContent = '0:00';
    renderNowPlaying();
    renderPlaylist();
    updateMediaSession();

    const needsGenerating = track.source === 'builtin' && !objectURLs.has(track.id);
    setLoading(true, needsGenerating ? 'Composing track…' : 'Loading…');
    try {
      const url = await urlFor(track);
      if (token !== loadToken) return; // a newer load() started meanwhile
      el.audio.src = url;
      if (autoplay) await el.audio.play();
    } catch (err) {
      if (token !== loadToken || err.name === 'AbortError') return;
      console.error('[Music]', err);
      toast(`Couldn't play “${track.title}”`, 'error');
    } finally {
      if (token === loadToken) setLoading(false);
    }
  }

  async function togglePlay() {
    if (!playlist.length) return;
    if (!el.audio.src) return load(index, true); // nothing loaded yet
    if (el.audio.paused) {
      try { await el.audio.play(); } catch (err) { if (err.name !== 'AbortError') toast('Playback was blocked by the browser', 'error'); }
    } else {
      el.audio.pause();
    }
  }

  function next() {
    if (prefs.shuffle && playlist.length > 1) {
      let i;
      do { i = Math.floor(Math.random() * playlist.length); } while (i === index);
      return load(i);
    }
    return load(index + 1);
  }

  function prev() {
    // Like most players: if we're more than 3s in, restart the current track
    if (el.audio.currentTime > 3) {
      el.audio.currentTime = 0;
      return;
    }
    load(index - 1);
  }

  /* ----------------------------- Uploads ------------------------------- */
  async function addFiles(files) {
    const audioFiles = [...files].filter((f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i.test(f.name));
    const rejected = files.length - audioFiles.length;
    if (rejected) toast(`${rejected} file${rejected > 1 ? 's were' : ' was'} not audio and skipped`, 'error');

    // With the database, the limit is PHP's upload limit; in browser-only mode it's our own
    const maxBytes = Api.isServer ? Api.maxUploadBytes : MAX_FILE_MB * 1024 * 1024;
    let added = 0;
    for (const file of audioFiles) {
      if (file.size > maxBytes) {
        toast(`“${file.name}” is larger than ${Math.round(maxBytes / 1048576)} MB`, 'error');
        continue;
      }
      const { title, artist } = parseFileName(file.name);
      const record = { id: uid(), title, artist, blob: file, addedAt: Date.now() };
      // Read the cover from the file we already have in memory and cache it
      // under the track's id, so a server upload never needs a second download.
      const cover = await MusicTags.readCover(file);
      artURLs.set(record.id, cover ? URL.createObjectURL(cover) : null);
      MusicDB.art.put(record.id, cover).catch(() => {});

      if (Api.isServer) {
        setLoading(true, `Uploading “${title}”…`);
        try {
          playlist.push(userTrack(await uploadToServer(record)));
          added++;
        } catch (err) {
          toast(`Upload failed: ${err.message}`, 'error');
        } finally {
          setLoading(false);
        }
        continue;
      }

      try {
        await MusicDB.put(record);
      } catch (err) {
        console.warn('[Music] Could not save upload; it will be available until reload', err);
      }
      playlist.push(userTrack(record));
      added++;
    }

    if (added) {
      renderPlaylist();
      toast(`Added ${added} track${added > 1 ? 's' : ''} to your playlist`, 'success');
      load(playlist.length - added, true); // play the first new track
    }
  }

  function userTrack(record) {
    return { ...record, source: 'user', duration: 0, colors: ['#F59E0B', '#7C2D12'] };
  }

  /**
   * Send a file to /api/tracks. FormData builds a "multipart/form-data"
   * request – the standard format browsers use to upload files.
   * The server saves the file and returns the track (including its URL).
   */
  function uploadToServer(record) {
    const form = new FormData();
    form.append('id', record.id);
    form.append('title', record.title);
    form.append('artist', record.artist);
    form.append('audio', record.blob, record.blob.name || `${record.title}.wav`);
    return Api.uploadTrack(form);
  }

  /**
   * Tracks uploaded before the database existed live in IndexedDB.
   * Move them to the server once, then delete the browser copy.
   */
  async function migrateBrowserUploads() {
    let saved = [];
    try { saved = await MusicDB.getAll(); } catch { return; }
    let moved = 0;
    for (const record of saved.sort((x, y) => x.addedAt - y.addedAt)) {
      try {
        playlist.push(userTrack(await uploadToServer(record)));
        await MusicDB.remove(record.id);
        moved++;
      } catch (err) {
        console.warn('[Music] Could not move upload to server', record.title, err);
        playlist.push(userTrack(record)); // still playable from the browser copy
      }
    }
    if (moved) toast(`Moved ${moved} uploaded track${moved > 1 ? 's' : ''} to the database`, 'success');
  }

  async function removeTrack(i) {
    const track = playlist[i];
    if (!track || track.source !== 'user') return;
    const wasCurrent = i === index;
    const wasPlaying = wasCurrent && !el.audio.paused;

    if (track.url) Api.send('DELETE', `tracks/${encodeURIComponent(track.id)}`); // stored on the server
    else {
      try { await MusicDB.remove(track.id); } catch { /* ignore */ }
    }
    if (objectURLs.has(track.id)) {
      URL.revokeObjectURL(objectURLs.get(track.id)); // free the memory
      objectURLs.delete(track.id);
    }
    pendingURLs.delete(track.id);
    forgetArt(track.id);
    playlist.splice(i, 1);

    if (wasCurrent) {
      el.audio.pause();
      el.audio.removeAttribute('src');
      el.audio.load();
      index = Math.min(i, playlist.length - 1);
      if (wasPlaying) load(index, true);
      else { renderNowPlaying(); renderPlaylist(); }
    } else {
      if (i < index) index--;
      renderPlaylist();
    }
    toast(`Removed “${track.title}”`, 'info');
  }

  /* --------------------------- Media Session --------------------------- */
  // Shows the track in the OS media controls / keyboard media keys
  function updateMediaSession() {
    if (!('mediaSession' in navigator) || !current()) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current().title,
      artist: current().artist,
      album: 'NEXUS Workspace',
      // Shows the cover in the OS media controls (e.g. Windows' volume popup)
      artwork: artURLs.get(current().id) ? [{ src: artURLs.get(current().id), sizes: '512x512' }] : [],
    });
  }

  function bindMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const handlers = {
      play: () => togglePlay(),
      pause: () => el.audio.pause(),
      previoustrack: prev,
      nexttrack: next,
    };
    Object.entries(handlers).forEach(([action, fn]) => {
      try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* unsupported action */ }
    });
  }

  /* -------------------------------- Init -------------------------------- */
  function bindEvents() {
    const a = el.audio;

    el.play.addEventListener('click', togglePlay);
    el.next.addEventListener('click', next);
    el.prev.addEventListener('click', prev);

    el.shuffle.addEventListener('click', () => {
      prefs.shuffle = !prefs.shuffle;
      savePrefs();
      renderToggles();
    });
    el.repeat.addEventListener('click', () => {
      prefs.repeat = !prefs.repeat;
      savePrefs();
      renderToggles();
    });

    // Audio element → UI
    a.addEventListener('play', renderPlayState);
    a.addEventListener('pause', renderPlayState);
    a.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(a.duration)) {
        current().duration = a.duration;
        el.duration.textContent = formatDuration(a.duration);
      }
    });
    a.addEventListener('timeupdate', () => {
      if (isSeeking || !a.duration) return;
      el.seek.value = Math.round((a.currentTime / a.duration) * 1000);
      el.currentTime.textContent = formatDuration(a.currentTime);
      setFill(el.seek);
    });
    a.addEventListener('ended', () => {
      if (prefs.repeat) {
        a.currentTime = 0;
        a.play();
      } else {
        next();
      }
    });
    a.addEventListener('error', () => {
      if (a.getAttribute('src')) toast('This audio file could not be played', 'error');
    });

    // Seek bar: preview while dragging ("input"), jump on release ("change")
    el.seek.addEventListener('input', () => {
      isSeeking = true;
      setFill(el.seek);
      const duration = a.duration || current()?.duration || 0;
      el.currentTime.textContent = formatDuration((el.seek.value / 1000) * duration);
    });
    el.seek.addEventListener('change', () => {
      if (a.duration) a.currentTime = (el.seek.value / 1000) * a.duration;
      isSeeking = false;
    });

    el.volume.addEventListener('input', () => {
      prefs.volume = Number(el.volume.value);
      prefs.muted = prefs.volume === 0;
      renderVolume();
    });
    el.volume.addEventListener('change', savePrefs);
    el.mute.addEventListener('click', () => {
      if (prefs.volume === 0) prefs.volume = 50;
      prefs.muted = !prefs.muted;
      savePrefs();
      renderVolume();
    });

    el.list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const i = Number(btn.closest('.track').dataset.index);
      if (btn.dataset.action === 'remove') return removeTrack(i);
      if (i === index && el.audio.src) togglePlay();
      else load(i, true);
    });

    el.upload.addEventListener('change', () => {
      if (el.upload.files.length) addFiles(el.upload.files);
      el.upload.value = ''; // allow choosing the same file again later
    });

    bindMediaSession();
  }

  async function init() {
    // Leftovers from the removed Spotify tab
    Storage.remove('spotifyLinks');
    Storage.remove('spotifyPrefs');

    Object.assign(el, {
      card: $('.card--music'),
      audio: $('#audio'),
      cover: $('#playerCover'),
      title: $('#playerTitle'),
      artist: $('#playerArtist'),
      status: $('#playerStatus'),
      seek: $('#playerSeek'),
      currentTime: $('#playerCurrent'),
      duration: $('#playerDuration'),
      play: $('#playerPlay'),
      prev: $('#playerPrev'),
      next: $('#playerNext'),
      shuffle: $('#playerShuffle'),
      repeat: $('#playerRepeat'),
      mute: $('#playerMute'),
      volume: $('#playerVolume'),
      volumeValue: $('#playerVolumeValue'),
      list: $('#playlist'),
      upload: $('#musicUpload'),
    });

    playlist = MusicSynth.TRACKS.map((t) => ({ ...t, source: 'builtin' }));
    bindEvents();
    renderVolume();
    renderToggles();
    renderNowPlaying();
    renderPlaylist();

    if (Api.isServer) {
      // Uploaded tracks come from MySQL; move any old browser-only uploads to the server
      Api.tracks.forEach((t) => playlist.push(userTrack(t)));
      renderPlaylist();
      await migrateBrowserUploads();
    } else {
      // Browser-only mode: uploads are kept in IndexedDB
      try {
        const saved = await MusicDB.getAll();
        saved.sort((x, y) => x.addedAt - y.addedAt).forEach((r) => playlist.push(userTrack(r)));
      } catch (err) {
        console.warn('[Music] Could not read saved uploads', err);
      }
    }

    // Restore the last selected track (without auto-playing – browsers block that)
    const last = playlist.findIndex((t) => t.id === prefs.lastId);
    if (last >= 0) index = last;
    renderNowPlaying();
    renderPlaylist();
    prerenderCurrent();
    loadAllArt(); // not awaited: covers appear as they're found
  }

  return { init };
})();

registerModule('music', Music);
