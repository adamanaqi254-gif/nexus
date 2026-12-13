/* =====================================================================
   NEXUS – weather.js
   Current weather from the free Open-Meteo API (no API key needed).

   FLOW
   1. Load the saved location (default: Kuala Lumpur).
   2. Show cached data instantly if it's fresh (< 10 min old).
   3. Otherwise fetch → show a skeleton loader → render or show an error.
   4. "Change location" searches Open-Meteo's geocoding API and lets the
      user pick from matching cities.

   APIs
   - Forecast:  https://api.open-meteo.com/v1/forecast
   - Geocoding: https://geocoding-api.open-meteo.com/v1/search
   ===================================================================== */

const Weather = (() => {
  const DEFAULT_LOCATION = {
    name: 'Kuala Lumpur',
    region: 'Kuala Lumpur, Malaysia',
    latitude: 3.1390,
    longitude: 101.6869,
  };
  const CACHE_MINUTES = 10;
  const REFRESH_MINUTES = 15;
  const TIMEOUT_MS = 10000;

  /**
   * WMO weather codes (returned by Open-Meteo) → [description, day icon, night icon, tone].
   * "tone" picks the icon's background colour in CSS.
   */
  const WMO = {
    0: ['Clear sky', 'sun', 'moon', 'sun'],
    1: ['Mainly clear', 'sun', 'moon', 'sun'],
    2: ['Partly cloudy', 'cloud-sun', 'cloud-moon', 'cloud'],
    3: ['Overcast', 'cloud', 'cloud', 'cloud'],
    45: ['Fog', 'cloud-fog', 'cloud-fog', 'cloud'],
    48: ['Freezing fog', 'cloud-fog', 'cloud-fog', 'cloud'],
    51: ['Light drizzle', 'cloud-drizzle', 'cloud-drizzle', 'rain'],
    53: ['Drizzle', 'cloud-drizzle', 'cloud-drizzle', 'rain'],
    55: ['Heavy drizzle', 'cloud-drizzle', 'cloud-drizzle', 'rain'],
    56: ['Freezing drizzle', 'cloud-drizzle', 'cloud-drizzle', 'rain'],
    57: ['Freezing drizzle', 'cloud-drizzle', 'cloud-drizzle', 'rain'],
    61: ['Light rain', 'cloud-rain', 'cloud-rain', 'rain'],
    63: ['Rain', 'cloud-rain', 'cloud-rain', 'rain'],
    65: ['Heavy rain', 'cloud-rain', 'cloud-rain', 'rain'],
    66: ['Freezing rain', 'cloud-rain', 'cloud-rain', 'rain'],
    67: ['Freezing rain', 'cloud-rain', 'cloud-rain', 'rain'],
    71: ['Light snow', 'cloud-snow', 'cloud-snow', 'cloud'],
    73: ['Snow', 'cloud-snow', 'cloud-snow', 'cloud'],
    75: ['Heavy snow', 'snowflake', 'snowflake', 'cloud'],
    77: ['Snow grains', 'snowflake', 'snowflake', 'cloud'],
    80: ['Rain showers', 'cloud-sun-rain', 'cloud-moon-rain', 'rain'],
    81: ['Rain showers', 'cloud-rain', 'cloud-rain', 'rain'],
    82: ['Violent showers', 'cloud-rain-wind', 'cloud-rain-wind', 'rain'],
    85: ['Snow showers', 'cloud-snow', 'cloud-snow', 'cloud'],
    86: ['Snow showers', 'cloud-snow', 'cloud-snow', 'cloud'],
    95: ['Thunderstorm', 'cloud-lightning', 'cloud-lightning', 'storm'],
    96: ['Thunderstorm, hail', 'cloud-hail', 'cloud-hail', 'storm'],
    99: ['Thunderstorm, hail', 'cloud-hail', 'cloud-hail', 'storm'],
  };

  let location = DEFAULT_LOCATION; // loaded in init(), after the database sync
  let controller = null;      // AbortController of the request in flight
  let searchController = null;
  const el = {};

  /* --------------------------- Network helpers --------------------------- */

  /**
   * fetch() with a timeout and cancellation.
   * If the user clicks refresh twice, we abort the first request so an
   * older, slower response can never overwrite a newer one.
   */
  async function fetchJSON(url, ctrl) {
    const timer = setTimeout(() => ctrl.abort(new DOMException('Request timed out', 'TimeoutError')), TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`Server responded with ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function forecastURL(loc) {
    const params = new URLSearchParams({
      latitude: loc.latitude,
      longitude: loc.longitude,
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m',
      wind_speed_unit: 'kmh',
      timezone: 'auto',
    });
    return `https://api.open-meteo.com/v1/forecast?${params}`;
  }

  /* ------------------------------ Rendering ------------------------------ */

  function setState(state) {
    el.body.dataset.state = state; // CSS shows the matching block
    el.refresh.disabled = state === 'loading';
  }

  function render(data) {
    const c = data.current;
    const [desc, dayIcon, nightIcon, tone] = WMO[c.weather_code] || ['Unknown', 'cloud', 'cloud', 'cloud'];
    const isNight = c.is_day === 0;

    el.icon.dataset.tone = isNight && tone === 'sun' ? 'night' : tone;
    el.icon.innerHTML = `<i data-lucide="${isNight ? nightIcon : dayIcon}"></i>`;
    el.temp.textContent = Math.round(c.temperature_2m);
    el.desc.textContent = desc;
    el.loc.textContent = location.region || location.name;
    el.humidity.textContent = `${Math.round(c.relative_humidity_2m)}%`;
    el.wind.textContent = `${Math.round(c.wind_speed_10m)} km/h`;
    el.feels.textContent = `${Math.round(c.apparent_temperature)}°C`;

    const updated = new Date(data.fetchedAt).toLocaleTimeString('en-US', {
      timeZone: TIMEZONE, hour: 'numeric', minute: '2-digit',
    });
    el.updated.textContent = `Updated ${updated} · Open-Meteo`;
    setState('ready');
    refreshIcons();
  }

  function showError(err) {
    let message = 'Check your internet connection and try again.';
    if (err?.name === 'TimeoutError' || err?.cause?.name === 'TimeoutError') message = 'The weather service took too long to respond.';
    else if (err?.message?.startsWith('Server')) message = `Weather service error (${err.message.replace(/\D/g, '')}).`;
    el.errorText.textContent = message;
    setState('error');
  }

  /* ------------------------------- Loading ------------------------------- */

  /**
   * Load weather for the current location.
   * @param {boolean} force  skip the cache (used by the refresh button)
   */
  async function load(force = false) {
    const cache = Storage.get('weatherCache');
    const sameLocation = cache && cache.lat === location.latitude && cache.lon === location.longitude;
    const fresh = sameLocation && Date.now() - cache.fetchedAt < CACHE_MINUTES * 60000;

    if (fresh && !force) {
      render(cache);
      return;
    }

    controller?.abort();
    controller = new AbortController();
    const ctrl = controller;
    setState('loading');

    try {
      const json = await fetchJSON(forecastURL(location), ctrl);
      const data = { current: json.current, fetchedAt: Date.now(), lat: location.latitude, lon: location.longitude };
      Storage.set('weatherCache', data);
      render(data);
    } catch (err) {
      if (ctrl !== controller) return; // a newer request replaced this one
      console.warn('[Weather]', err);
      // Fall back to stale cached data for the same place, if we have it
      if (sameLocation) {
        render(cache);
        toast('Showing last known weather (offline)', 'info');
      } else {
        showError(err);
      }
    }
  }

  /* --------------------------- Location search --------------------------- */

  function toggleSearch(open = el.search.hidden) {
    el.search.hidden = !open;
    el.locationBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      el.query.value = '';
      el.results.innerHTML = '';
      el.query.focus();
    }
  }

  /** Query the geocoding API and list matching places. */
  async function search(query) {
    searchController?.abort();
    searchController = new AbortController();
    const ctrl = searchController;
    el.results.innerHTML = '<li class="weather-results__msg">Searching…</li>';

    const params = new URLSearchParams({ name: query, count: 5, language: 'en', format: 'json' });
    try {
      const json = await fetchJSON(`https://geocoding-api.open-meteo.com/v1/search?${params}`, ctrl);
      const results = json.results || [];
      if (!results.length) {
        el.results.innerHTML = `<li class="weather-results__msg">No places found for “${escapeHTML(query)}”.</li>`;
        return;
      }
      el.results.innerHTML = results.map((r, i) => {
        const region = [r.admin1, r.country].filter(Boolean).join(', ');
        return `<li><button type="button" data-index="${i}">
          <strong>${escapeHTML(r.name)}</strong><span>${escapeHTML(region)}</span>
        </button></li>`;
      }).join('');
      el.results._data = results; // keep the raw results to read on click
    } catch (err) {
      if (ctrl !== searchController) return;
      el.results.innerHTML = '<li class="weather-results__msg">Search failed. Check your connection.</li>';
    }
  }

  function pickLocation(r) {
    location = {
      name: r.name,
      region: [r.name, r.country].filter(Boolean).join(', '),
      latitude: r.latitude,
      longitude: r.longitude,
    };
    Storage.set('weatherLocation', location);
    Api.saveSettings({ weatherLocation: location });
    toggleSearch(false);
    toast(`Location set to ${r.name}`, 'success');
    load(true);
  }

  /* ------------------------------- Init ---------------------------------- */
  function init() {
    location = Storage.get('weatherLocation', DEFAULT_LOCATION);
    Object.assign(el, {
      body: $('#weatherBody'),
      icon: $('#weatherIcon'),
      temp: $('#weatherTemp'),
      desc: $('#weatherDesc'),
      loc: $('#weatherLoc'),
      humidity: $('#weatherHumidity'),
      wind: $('#weatherWind'),
      feels: $('#weatherFeels'),
      updated: $('#weatherUpdated'),
      errorText: $('#weatherErrorText'),
      refresh: $('#weatherRefresh'),
      locationBtn: $('#weatherLocationBtn'),
      search: $('#weatherSearch'),
      query: $('#weatherQuery'),
      results: $('#weatherResults'),
    });

    el.refresh.addEventListener('click', () => load(true));
    $('#weatherRetry').addEventListener('click', () => load(true));
    el.locationBtn.addEventListener('click', () => toggleSearch());

    el.search.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = el.query.value.trim();
      if (q.length < 2) {
        el.query.classList.add('is-invalid');
        setTimeout(() => el.query.classList.remove('is-invalid'), 600);
        return;
      }
      search(q);
    });
    el.query.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleSearch(false); });
    el.results.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-index]');
      if (btn) pickLocation(el.results._data[Number(btn.dataset.index)]);
    });

    load();
    setInterval(() => { if (!document.hidden) load(); }, REFRESH_MINUTES * 60000);
  }

  return { init, load };
})();

registerModule('weather', Weather);
