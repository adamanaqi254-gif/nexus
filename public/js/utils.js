/* =====================================================================
   NEXUS – utils.js
   Small helpers shared by every widget:
   - DOM shortcuts ($, $$) and safe HTML escaping
   - an Event Bus so widgets can talk without depending on each other
   - toast notifications
   - Malaysia-timezone date helpers
   - a module registry used by app.js to start each widget
   ===================================================================== */

/* ----------------------------- DOM helpers ----------------------------- */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/**
 * Escape user-provided text before putting it into innerHTML.
 * SECURITY: without this, a task named "<img src=x onerror=alert(1)>"
 * would execute JavaScript (an XSS attack).
 */
function escapeHTML(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Generate a unique id for tasks, events, links… */
function uid() {
  // crypto.randomUUID only exists on secure origins (https / localhost / file),
  // so we keep a fallback for plain http (e.g. http://nexus.test).
  if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

const pad = (n) => String(n).padStart(2, '0');

/** 125 → "2:05" */
function formatDuration(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const s = Math.floor(totalSeconds);
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

/* -------------------------------- Icons -------------------------------- */
/**
 * Lucide turns every <i data-lucide="name"> into an <svg>.
 * Widgets call this after rendering new HTML. Calls are batched into a
 * single animation frame so rendering 50 tasks only scans the DOM once.
 */
let iconFrame = 0;
function refreshIcons() {
  if (!window.lucide) return; // CDN blocked/offline → app still works, just without icons
  cancelAnimationFrame(iconFrame);
  iconFrame = requestAnimationFrame(() => window.lucide.createIcons());
}

/* ------------------------------ Event Bus ------------------------------ */
/**
 * Publish/subscribe messaging between widgets.
 * Example: Tasks emits 'tasks:change' → Welcome updates its counter.
 * Tasks doesn't need to know Welcome exists = loose coupling.
 */
const Bus = (() => {
  const target = new EventTarget();
  return {
    on(type, handler) {
      target.addEventListener(type, (event) => handler(event.detail));
    },
    emit(type, detail) {
      target.dispatchEvent(new CustomEvent(type, { detail }));
    },
  };
})();

/* -------------------------------- Toasts ------------------------------- */
const TOAST_ICONS = { success: 'circle-check', error: 'circle-alert', info: 'info' };

/**
 * Show a short, non-blocking message in the corner of the screen.
 * @param {string} message
 * @param {'info'|'success'|'error'} type
 */
function toast(message, type = 'info', duration = 2800) {
  const region = $('#toastRegion');
  if (!region) return;
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `<i data-lucide="${TOAST_ICONS[type] || 'info'}"></i><span>${escapeHTML(message)}</span>`;
  region.appendChild(el);
  refreshIcons();

  // Keep at most 3 toasts on screen
  while (region.children.length > 3) region.firstElementChild.remove();

  setTimeout(() => {
    el.classList.add('is-leaving');
    el.addEventListener('transitionend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 400); // safety net if no transition ran
  }, duration);
}

/* ------------------------ Malaysia time helpers ------------------------ */
/*
   The spec asks for Malaysia time no matter where the user is.
   Intl.DateTimeFormat with `timeZone` converts any Date to that zone,
   and formatToParts() gives us the individual numbers.
*/
const DEFAULT_TIMEZONE = 'Asia/Kuala_Lumpur';
let TIMEZONE = DEFAULT_TIMEZONE; // the user can change it in Settings / the clock card

function makeZonedFormatter(timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23', // 0–23 (avoids the "24:00" quirk of hour12:false)
  });
}
let zonedPartsFormatter = makeZonedFormatter(TIMEZONE);

/** True if the browser knows this IANA time zone name (e.g. "Asia/Tokyo"). */
function isValidTimezone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Switch the whole app to another time zone. Every widget that shows a
 * time or uses "today" (clock, greeting, calendar, focus stats) follows.
 */
function setTimezone(timeZone) {
  if (!isValidTimezone(timeZone) || timeZone === TIMEZONE) return false;
  TIMEZONE = timeZone;
  zonedPartsFormatter = makeZonedFormatter(timeZone);
  Bus.emit('timezone:change', timeZone);
  return true;
}

/** "GMT+8", "GMT-5", "GMT+5:30" for a time zone, right now. */
function gmtOffset(timeZone = TIMEZONE) {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(new Date())
    .find((p) => p.type === 'timeZoneName');
  return part?.value || 'GMT'; // UTC itself is shown as plain "GMT"
}

/** Returns { year, month (1-12), day, hour (0-23), minute, second } in the app's time zone. */
function getZonedParts(date = new Date()) {
  const parts = {};
  for (const { type, value } of zonedPartsFormatter.formatToParts(date)) parts[type] = Number(value);
  return parts;
}

/** Build a sortable date key like "2026-12-10" (month is 1-based). */
function dateKey(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Today's key in the app's time zone. Used by the calendar, timer stats and welcome card. */
function todayKey() {
  const p = getZonedParts();
  return dateKey(p.year, p.month, p.day);
}

/* --------------------------- Module registry --------------------------- */
/**
 * Each widget file calls registerModule('name', Widget) at the bottom.
 * app.js then starts them in order, each inside its own try/catch –
 * so if one widget breaks, the rest of the dashboard still works.
 */
const Modules = [];
function registerModule(name, module) {
  Modules.push({ name, module });
}
