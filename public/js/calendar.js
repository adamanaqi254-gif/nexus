/* =====================================================================
   NEXUS – calendar.js
   Monthly calendar with events saved in LocalStorage.

   DATA SHAPE
   events = {
     "2026-12-10": [{ id, title, time: "14:30" | "" }],
     ...
   }
   Using the date string as the key makes "events on day X" an instant
   lookup, and the YYYY-MM-DD format sorts correctly as plain text.
   ===================================================================== */

const Calendar = (() => {
  const monthFormatter = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
  const dayFormatter = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  let events = {}; // loaded in init(), after the database sync
  let today = todayKey();
  let selected = today;
  let viewYear;
  let viewMonth; // 0–11 (JavaScript months are zero-based!)
  const el = {};

  /* ------------------------------ Helpers ------------------------------ */

  /** "2026-12-10" → { y: 2026, m: 11, d: 10 } with a 0-based month */
  function parseKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return { y, m: m - 1, d };
  }

  const keyOf = (date) => dateKey(date.getFullYear(), date.getMonth() + 1, date.getDate());

  /** Format "14:30" → "2:30 PM" */
  function formatTime(hhmm) {
    if (!hhmm) return 'All day';
    const [h, m] = hhmm.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
  }

  const countFor = (key) => (events[key] || []).length;

  function save() {
    Storage.set('events', events);
    Bus.emit('events:change');
  }

  /* ------------------------------ Month grid --------------------------- */

  /**
   * Build 42 cells (6 weeks) so the calendar never changes height.
   * Weeks start on Monday: JS getDay() gives Sun=0, so (getDay()+6)%7
   * converts it to Mon=0 … Sun=6.
   */
  function renderGrid() {
    const first = new Date(viewYear, viewMonth, 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(viewYear, viewMonth, 1 - offset); // JS Date handles negative days for us

    let html = '';
    for (let i = 0; i < 42; i++) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = keyOf(date);
      const count = countFor(key);
      const classes = ['cal-day'];
      if (date.getMonth() !== viewMonth) classes.push('is-outside');
      if (key === today) classes.push('is-today');
      if (key === selected) classes.push('is-selected');
      if (date.getDay() === 0 || date.getDay() === 6) classes.push('is-weekend');

      const dots = count ? `<span class="cal-day__dots">${'<i></i>'.repeat(Math.min(count, 3))}</span>` : '<span class="cal-day__dots"></span>';
      const label = `${dayFormatter.format(date)}${count ? `, ${count} event${count > 1 ? 's' : ''}` : ''}`;

      html += `<button type="button" class="${classes.join(' ')}" data-key="${key}" role="gridcell"
        aria-label="${label}" ${key === selected ? 'aria-selected="true"' : ''}>
        <span>${date.getDate()}</span>${dots}
      </button>`;
    }
    el.grid.innerHTML = html;
    el.label.textContent = monthFormatter.format(new Date(viewYear, viewMonth, 1));
  }

  /* ------------------------------ Day panel ---------------------------- */

  function renderDay() {
    const { y, m, d } = parseKey(selected);
    const list = [...(events[selected] || [])].sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    const isToday = selected === today;

    el.eyebrow.textContent = isToday ? 'Today' : 'Selected day';
    el.dayLabel.textContent = dayFormatter.format(new Date(y, m, d));
    el.dayCount.textContent = `${list.length} event${list.length === 1 ? '' : 's'}`;

    el.list.innerHTML = list.length
      ? list.map((ev) => `
        <li class="event" data-id="${ev.id}">
          <span class="event__time">${formatTime(ev.time)}</span>
          <span class="event__title">${escapeHTML(ev.title)}</span>
          <button class="icon-btn" type="button" data-action="delete" aria-label="Delete event “${escapeHTML(ev.title)}”">
            <i data-lucide="x"></i>
          </button>
        </li>`).join('')
      : `<li class="empty-state">
          <span class="empty-state__icon"><i data-lucide="calendar-plus"></i></span>
          <p class="empty-state__title">No events</p>
          <p class="empty-state__text">Nothing planned for this day. Add one below.</p>
        </li>`;
  }

  function render() {
    renderGrid();
    renderDay();
    refreshIcons();
  }

  /* ------------------------------ Actions ------------------------------ */

  function goToMonth(delta) {
    // new Date() normalises month 12 → January next year, -1 → December last year
    const d = new Date(viewYear, viewMonth + delta, 1);
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    renderGrid();
    refreshIcons();
  }

  function select(key) {
    selected = key;
    const { y, m } = parseKey(key);
    if (y !== viewYear || m !== viewMonth) {
      viewYear = y;
      viewMonth = m;
    }
    render();
  }

  function goToday() {
    today = todayKey();
    select(today);
  }

  function addEvent(title, time) {
    const event = { id: uid(), title, time };
    (events[selected] ||= []).push(event);
    save();
    render();
    Api.send('POST', 'events', { ...event, date: selected });
    toast('Event added', 'success');
  }

  function deleteEvent(id) {
    events[selected] = (events[selected] || []).filter((ev) => ev.id !== id);
    if (!events[selected].length) delete events[selected]; // keep storage tidy
    save();
    render();
    Api.send('DELETE', `events/${encodeURIComponent(id)}`);
  }

  /* -------------------------------- Init ------------------------------- */
  function init() {
    events = Storage.get('events', {});
    Object.assign(el, {
      grid: $('#calGrid'),
      label: $('#calLabel'),
      dayLabel: $('#calDayLabel'),
      eyebrow: $('#calDayEyebrow'),
      dayCount: $('#calDayCount'),
      list: $('#eventList'),
      form: $('#eventForm'),
      title: $('#eventTitle'),
      time: $('#eventTime'),
    });

    const { y, m } = parseKey(today);
    viewYear = y;
    viewMonth = m;

    $('#calPrev').addEventListener('click', () => goToMonth(-1));
    $('#calNext').addEventListener('click', () => goToMonth(1));
    $('#calToday').addEventListener('click', goToday);

    el.grid.addEventListener('click', (e) => {
      const cell = e.target.closest('.cal-day');
      if (cell) select(cell.dataset.key);
    });

    el.list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="delete"]');
      if (btn) deleteEvent(btn.closest('.event').dataset.id);
    });

    el.form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = el.title.value.trim();
      if (!title) {
        el.title.classList.add('is-invalid');
        el.title.focus();
        setTimeout(() => el.title.classList.remove('is-invalid'), 600);
        toast('Give your event a title', 'error');
        return;
      }
      addEvent(title, el.time.value);
      el.title.value = '';
      el.time.value = '';
    });

    // At midnight (Malaysia time) move the "today" highlight
    Bus.on('clock:day', (key) => {
      const wasOnToday = selected === today;
      today = key;
      if (wasOnToday) select(today);
      else render();
    });

    render();
  }

  return { init, countFor };
})();

registerModule('calendar', Calendar);
