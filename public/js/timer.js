/* =====================================================================
   NEXUS – timer.js
   Pomodoro focus timer: 25 min focus / 5 min short break / 15 min long
   break, with a circular SVG countdown, a chime and desktop notification.

   WHY AN "END TIME" INSTEAD OF COUNTING DOWN?
   Browsers slow down setInterval in background tabs (sometimes to once a
   minute). If we did "remaining -= 1" every second, the timer would drift.
   Instead we store WHEN the session ends and compute
   remaining = endTime - Date.now(), which is always correct.
   ===================================================================== */

const Timer = (() => {
  const MODES = {
    focus: { label: 'Focus', minutes: 25, idle: 'Time to focus', running: 'Stay focused' },
    short: { label: 'Short Break', minutes: 5, idle: 'Take a short break', running: 'Breathe & relax' },
    long: { label: 'Long Break', minutes: 15, idle: 'Take a long break', running: 'Recharge fully' },
  };
  const SESSIONS_PER_CYCLE = 4; // after 4 focus sessions → long break

  const BASE_TITLE = document.title;
  const RADIUS = 96;
  const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

  const el = {};
  let mode = 'focus';
  let remaining = MODES.focus.minutes * 60000; // milliseconds
  let endTime = null;   // timestamp when the running session ends
  let interval = null;
  let cycle = 0;        // focus sessions finished in the current cycle (0–3)
  let audioCtx = null;

  /* --------------------------- Persistence ---------------------------- */
  // Stats are stored per day, so the counter resets automatically tomorrow
  function getStats() {
    const stats = Storage.get('focusStats', { date: todayKey(), sessions: 0 });
    return stats.date === todayKey() ? stats : { date: todayKey(), sessions: 0 };
  }

  const getTodaySessions = () => getStats().sessions;

  function saveState() {
    Storage.set('timerState', { mode, remaining, endTime, cycle });
  }

  /* ----------------------------- Rendering ---------------------------- */
  const totalFor = (m) => MODES[m].minutes * 60000;
  const isRunning = () => endTime !== null;

  function format(ms) {
    const total = Math.ceil(ms / 1000);
    return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
  }

  function render() {
    const text = format(remaining);
    el.time.textContent = text;
    el.label.textContent = isRunning() ? MODES[mode].running : (remaining < totalFor(mode) ? 'Paused' : MODES[mode].idle);

    // The ring: dashoffset 0 = full circle, CIRCUMFERENCE = empty
    const progress = remaining / totalFor(mode);
    el.arc.style.strokeDashoffset = CIRCUMFERENCE * (1 - progress);

    el.start.classList.toggle('is-playing', isRunning());
    el.start.setAttribute('aria-label', isRunning() ? 'Pause timer' : 'Start timer');
    el.wrap.dataset.mode = mode;

    $$('#timerModes [data-mode]').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    el.dots.innerHTML = Array.from({ length: SESSIONS_PER_CYCLE }, (_, i) =>
      `<span class="timer__dot ${i < cycle ? 'is-filled' : ''}"></span>`).join('');
    el.dots.setAttribute('aria-label', `${cycle} of ${SESSIONS_PER_CYCLE} focus sessions completed in this cycle`);
    el.today.textContent = getTodaySessions();

    // Show the countdown in the browser tab while running
    document.title = isRunning() ? `${text} · ${MODES[mode].label} — NEXUS` : BASE_TITLE;
    $('#navTimerLive').hidden = !isRunning();
  }

  /* ------------------------------ Sound ------------------------------- */
  /**
   * Browsers only allow audio after a user gesture (click/tap).
   * We create/resume the AudioContext when "Start" is clicked so the
   * chime can play later, even if the user is in another tab.
   */
  function unlockAudio() {
    try {
      audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch { /* Web Audio not supported */ }
  }

  /** A soft three-note chime (C6 – E6 – G6) generated with oscillators. */
  function playChime() {
    if (!Settings.get('sound') || !audioCtx) return;
    const now = audioCtx.currentTime;
    [1046.5, 1318.5, 1568].forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const start = now + i * 0.18;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02); // quick attack
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.4); // long, soft decay
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + 1.5);
    });
  }

  function notify(title, body) {
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try { new Notification(title, { body, icon: 'assets/favicon.svg' }); } catch { /* ignore */ }
    }
  }

  /* ----------------------------- Controls ----------------------------- */
  function tick() {
    remaining = Math.max(0, endTime - Date.now());
    if (remaining === 0) complete();
    else render();
  }

  function start() {
    if (isRunning()) return;
    unlockAudio();
    if (remaining <= 0) remaining = totalFor(mode);
    endTime = Date.now() + remaining;
    interval = setInterval(tick, 250); // 4×/sec keeps the display snappy
    saveState();
    render();

    // Ask for notification permission the first time the timer is used
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().then(() => Settings.updateNotifyStatus());
    }
  }

  function pause() {
    if (!isRunning()) return;
    remaining = Math.max(0, endTime - Date.now());
    endTime = null;
    clearInterval(interval);
    saveState();
    render();
  }

  function reset() {
    pause();
    remaining = totalFor(mode);
    saveState();
    render();
  }

  function setMode(newMode) {
    pause();
    mode = newMode;
    remaining = totalFor(mode);
    saveState();
    render();
  }

  /** Called when the countdown reaches zero. */
  function complete() {
    clearInterval(interval);
    endTime = null;

    let message;
    let next;
    if (mode === 'focus') {
      const stats = getStats();
      stats.sessions += 1;
      Storage.set('focusStats', stats);
      Api.send('POST', 'sessions', { mode: 'focus', minutes: MODES.focus.minutes, date: stats.date });
      cycle += 1;
      Bus.emit('timer:session', stats.sessions);

      if (cycle >= SESSIONS_PER_CYCLE) {
        cycle = 0;
        next = 'long';
        message = 'Great work! You earned a long break.';
      } else {
        next = 'short';
        message = 'Focus session complete. Time for a short break.';
      }
    } else {
      next = 'focus';
      message = 'Break is over. Ready to focus?';
    }

    playChime();
    notify('NEXUS Focus Timer', message);
    toast(message, 'success', 5000);

    mode = next;
    remaining = totalFor(mode);
    saveState();
    render();
  }

  /** Skip to the next phase without counting the current one. */
  function skip() {
    pause();
    if (mode === 'focus') setMode(cycle + 1 >= SESSIONS_PER_CYCLE ? 'long' : 'short');
    else setMode('focus');
  }

  /** Restore a timer that was running before the page was reloaded. */
  function restore() {
    const saved = Storage.get('timerState');
    if (!saved || !MODES[saved.mode]) return;
    mode = saved.mode;
    cycle = Math.min(saved.cycle || 0, SESSIONS_PER_CYCLE - 1);
    if (saved.endTime && saved.endTime > Date.now()) {
      endTime = saved.endTime;
      remaining = endTime - Date.now();
      interval = setInterval(tick, 250);
    } else if (saved.endTime) {
      remaining = totalFor(mode); // it finished while the page was closed
    } else {
      remaining = Math.min(saved.remaining ?? totalFor(mode), totalFor(mode));
    }
  }

  /* ------------------------------- Init ------------------------------- */
  function init() {
    Object.assign(el, {
      wrap: $('.timer'),
      time: $('#timerTime'),
      label: $('#timerLabel'),
      arc: $('#timerArc'),
      start: $('#timerStart'),
      dots: $('#timerDots'),
      today: $('#timerToday'),
    });
    el.arc.style.strokeDasharray = CIRCUMFERENCE;

    el.start.addEventListener('click', () => (isRunning() ? pause() : start()));
    $('#timerReset').addEventListener('click', reset);
    $('#timerSkip').addEventListener('click', skip);
    $('#timerModes').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mode]');
      if (btn && btn.dataset.mode !== mode) setMode(btn.dataset.mode);
    });

    // Space bar starts/pauses when the Focus Timer view is open
    document.addEventListener('keydown', (e) => {
      const typing = e.target.closest('input, textarea, select, [contenteditable]');
      if (e.code === 'Space' && !typing && App.currentView === 'timer' && !e.target.closest('button')) {
        e.preventDefault();
        isRunning() ? pause() : start();
      }
    });

    Bus.on('clock:day', render); // reset "today" counter at midnight

    // If a timer resumed after a reload, the chime still needs a user gesture to unlock audio
    document.addEventListener('pointerdown', unlockAudio, { once: true });

    restore();
    render();
  }

  return { init, getTodaySessions };
})();

registerModule('timer', Timer);
