/* =====================================================================
   NEXUS – clock.js
   Real-time digital clock in the user's chosen time zone
   (default Asia/Kuala_Lumpur, changeable by searching a city/country).

   KEY IDEAS
   - Intl.DateTimeFormat converts the current instant into ANY time zone,
     so the clock shows Tokyo time even if the computer is set to Malaysia.
   - Time zones are stored as IANA names ("Asia/Tokyo"), never as fixed
     offsets like "+9": the name knows about daylight-saving changes,
     a fixed number doesn't (London is GMT+0 in winter, GMT+1 in summer).
   - We align the timer to the start of each real second, so the seconds
     digit flips at the right moment instead of up to 999ms late.
   - Other widgets subscribe to 'clock:minute' / 'clock:day' instead of
     running their own timers.
   ===================================================================== */

const Clock = (() => {
  // Formatters are bound to ONE time zone, so they're rebuilt when it changes
  let timeFormatter;
  let dateFormatter;

  function buildFormatters() {
    timeFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true,
    });
    dateFormatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: TIMEZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
  }

  const el = {};
  let lastMinute = null;
  let lastDay = null;

  /** Split "09:05:07 PM" into named pieces using formatToParts(). */
  function readTime(now) {
    const parts = {};
    for (const { type, value } of timeFormatter.formatToParts(now)) parts[type] = value;
    return {
      hour: parts.hour,
      minute: parts.minute,
      second: parts.second,
      period: (parts.dayPeriod || '').toUpperCase(), // "AM" / "PM"
    };
  }

  /** Runs once per second: updates the DOM and broadcasts minute/day changes. */
  function tick() {
    const now = new Date();
    const t = readTime(now);
    const z = getZonedParts(now);

    el.hm.textContent = `${t.hour}:${t.minute}`;
    el.sec.textContent = t.second;
    el.ampm.textContent = t.period;
    el.topbar.textContent = `${t.hour}:${t.minute} ${t.period}`;

    // How much of the local day has passed
    const secondsToday = z.hour * 3600 + z.minute * 60 + z.second;
    const percent = Math.floor((secondsToday / 86400) * 100);
    el.dayBar.style.width = `${percent}%`;
    el.dayPercent.textContent = `${percent}%`;

    const minuteKey = `${z.hour}:${z.minute}`;
    if (minuteKey !== lastMinute) {
      lastMinute = minuteKey;
      Bus.emit('clock:minute', z);
    }

    const day = dateKey(z.year, z.month, z.day);
    if (day !== lastDay) {
      el.date.textContent = dateFormatter.format(now);
      // Midnight rolled over – or a time zone change moved us to another date.
      // Either way "today" changed, so the calendar/tasks must refresh.
      if (lastDay !== null) Bus.emit('clock:day', day);
      lastDay = day;
    }
  }

  /** Start ticking exactly on the next full second, then every 1000ms. */
  function start() {
    tick();
    const msToNextSecond = 1000 - (Date.now() % 1000);
    setTimeout(() => {
      tick();
      setInterval(tick, 1000);
    }, msToNextSecond);
  }

  /** "GMT+8" chip and "Kuala Lumpur, Malaysia" line under the date. */
  function renderZone() {
    el.offset.textContent = gmtOffset();
    el.zone.textContent = Settings.get('timezoneLabel') || TIMEZONE;
    el.card.setAttribute('aria-label', `Local time – ${el.zone.textContent}`);
  }

  /* ----------------------------- Place search ----------------------------
     Open-Meteo's free geocoding API (the same one the weather widget uses)
     returns an IANA "timezone" for every place, e.g. Tokyo → "Asia/Tokyo".
     So the user can type a city OR a country and we get the right zone.
     ---------------------------------------------------------------------- */
  let searchCtrl = null;
  let results = [];

  function openSearch() {
    if (location.hash && location.hash !== '#dashboard') location.hash = ''; // the clock lives on the dashboard
    el.search.hidden = false;
    el.toggle.setAttribute('aria-expanded', 'true');
    el.card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => el.query.focus(), 50);
  }

  function closeSearch() {
    el.search.hidden = true;
    el.toggle.setAttribute('aria-expanded', 'false');
    el.query.value = '';
    el.results.innerHTML = '';
    searchCtrl?.abort();
  }

  /** Current time in another zone, e.g. "3:42 PM" – shown next to each result. */
  const timeIn = (timeZone) => new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date());

  async function search(query) {
    searchCtrl?.abort(); // cancel the previous request if the user searches again quickly
    searchCtrl = new AbortController();
    el.results.innerHTML = '<li class="weather-results__msg">Searching…</li>';
    try {
      const params = new URLSearchParams({ name: query, count: 6, language: 'en', format: 'json' });
      const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal: searchCtrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      // Skip places without a time zone the browser understands
      results = (json.results || []).filter((r) => r.timezone && isValidTimezone(r.timezone));
      if (!results.length) {
        el.results.innerHTML = `<li class="weather-results__msg">No places found for “${escapeHTML(query)}”.</li>`;
        return;
      }
      el.results.innerHTML = results.map((r, i) => {
        // A country result ("Japan") would otherwise say "Japan · Japan"
        const region = r.name === r.country ? 'Country' : [r.admin1, r.country].filter(Boolean).join(', ');
        return `<li><button type="button" data-index="${i}">
          <span><strong>${escapeHTML(r.name)}</strong><span>${escapeHTML(region)} · ${escapeHTML(gmtOffset(r.timezone))}</span></span>
          <span class="result-time">${timeIn(r.timezone)}</span>
        </button></li>`;
      }).join('');
    } catch (err) {
      if (err.name === 'AbortError') return;
      el.results.innerHTML = '<li class="weather-results__msg">Search failed. Check your connection.</li>';
    }
  }

  function pick(place) {
    // A country result ("Japan") has no separate country field worth repeating
    const label = place.country && place.country !== place.name ? `${place.name}, ${place.country}` : place.name;
    Settings.changeTimezone(place.timezone, label);
    closeSearch();
  }

  /** Format any date in the chosen time zone (used by the welcome card). */
  const formatDate = (date = new Date()) => dateFormatter.format(date);

  function init() {
    el.card = $('.card--clock');
    el.hm = $('#clockHM');
    el.sec = $('#clockSec');
    el.ampm = $('#clockAmPm');
    el.date = $('#clockDate');
    el.topbar = $('#topbarClock');
    el.dayBar = $('#dayProgress');
    el.dayPercent = $('#dayPercent');
    el.offset = $('#clockOffset');
    el.zone = $('#clockZone');
    el.toggle = $('#clockChange');
    el.search = $('#clockSearch');
    el.query = $('#clockQuery');
    el.results = $('#clockResults');

    el.toggle.addEventListener('click', () => (el.search.hidden ? openSearch() : closeSearch()));
    el.search.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = el.query.value.trim();
      if (q.length >= 2) search(q);
    });
    el.query.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSearch(); });
    el.results.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-index]');
      if (btn) pick(results[Number(btn.dataset.index)]);
    });

    // Settings changed the zone → new formatters, redraw immediately (don't wait a second)
    Bus.on('timezone:change', () => {
      buildFormatters();
      lastMinute = null;
      renderZone();
      tick();
    });
    Bus.on('settings:change', renderZone); // label may change without the zone changing

    buildFormatters();
    renderZone();
    start();
  }

  return { init, formatDate, openSearch };
})();

registerModule('clock', Clock);
