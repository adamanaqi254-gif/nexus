/* =====================================================================
   NEXUS – links.js
   Quick links: custom website shortcuts with name, URL and icon.

   ICONS
   We load each site's favicon from Google's public favicon service.
   If it fails (offline, unknown site), we fall back to a coloured
   letter tile – so there's never a broken image.

   SECURITY
   URLs are parsed with the URL constructor and ONLY http/https are
   allowed. This blocks "javascript:alert(1)" style links, which would
   run code when clicked.
   ===================================================================== */

const Links = (() => {
  const DEFAULT_LINKS = [
    { name: 'GitHub', url: 'https://github.com' },
    { name: 'Gmail', url: 'https://mail.google.com' },
    { name: 'YouTube', url: 'https://www.youtube.com' },
    { name: 'MDN Docs', url: 'https://developer.mozilla.org' },
    { name: 'Stack Overflow', url: 'https://stackoverflow.com' },
    { name: 'LinkedIn', url: 'https://www.linkedin.com' },
  ].map((l) => ({ ...l, id: uid() }));

  const TILE_COLORS = ['#4F46E5', '#7C3AED', '#0284C7', '#059669', '#E11D48', '#D97706', '#0F766E', '#9333EA'];

  let links = [];
  const el = {};

  const save = () => Storage.set('links', links);

  /**
   * Turn user input into a safe, absolute URL.
   * "github.com" → "https://github.com/"   |   "javascript:…" → null
   */
  function normalizeURL(input) {
    let value = input.trim();
    if (!value) return null;
    if (!/^[a-z][a-z\d+.-]*:/i.test(value)) value = `https://${value}`; // add a scheme if missing
    try {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol)) return null;
      if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
      return url.href;
    } catch {
      return null;
    }
  }

  const hostOf = (url) => new URL(url).hostname.replace(/^www\./, '');

  /** Same name → same colour, so letter tiles look consistent. */
  function colorFor(text) {
    let hash = 0;
    for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return TILE_COLORS[hash % TILE_COLORS.length];
  }

  /* ------------------------------ Rendering ----------------------------- */
  function render() {
    if (!links.length) {
      el.grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">
        <span class="empty-state__icon"><i data-lucide="bookmark-plus"></i></span>
        <p class="empty-state__title">No shortcuts yet</p>
        <p class="empty-state__text">Add the websites you visit most for one-click access.</p>
      </div>`;
      refreshIcons();
      return;
    }

    el.grid.innerHTML = links.map((l, i) => {
      const host = hostOf(l.url);
      const letter = escapeHTML((l.name || host).charAt(0).toUpperCase());
      const favicon = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
      // The remove <button> is a SIBLING of the <a>: HTML forbids buttons inside links.
      return `<div class="link-tile" data-id="${l.id}" style="animation-delay:${i * 30}ms">
        <a class="link-tile__link" href="${escapeHTML(l.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHTML(l.url)}">
          <span class="link-tile__icon" style="background:${colorFor(host)}" data-letter="${letter}">
            <img src="${favicon}" alt="" loading="lazy" width="24" height="24">
          </span>
          <span class="link-tile__name">${escapeHTML(l.name)}</span>
          <span class="link-tile__host">${escapeHTML(host)}</span>
        </a>
        <button class="link-tile__remove" type="button" data-action="remove" aria-label="Remove ${escapeHTML(l.name)}">
          <i data-lucide="x"></i>
        </button>
      </div>`;
    }).join('');

    // Favicon loaded → light tile background. Failed → keep the letter tile.
    $$('.link-tile__icon img', el.grid).forEach((img) => {
      const tile = img.parentElement;
      const onLoad = () => { tile.style.background = 'var(--surface-2)'; };
      const onError = () => { tile.textContent = tile.dataset.letter; };
      if (img.complete && img.naturalWidth) onLoad();
      img.addEventListener('load', onLoad);
      img.addEventListener('error', onError);
    });
    refreshIcons();
  }

  /* ------------------------------- Form --------------------------------- */
  function toggleForm(open = el.form.hidden) {
    el.form.hidden = !open;
    el.toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      el.form.reset();
      el.name.focus();
    }
  }

  function invalid(input, message) {
    input.classList.add('is-invalid');
    input.focus();
    setTimeout(() => input.classList.remove('is-invalid'), 600);
    toast(message, 'error');
  }

  function handleSubmit(e) {
    e.preventDefault();
    const url = normalizeURL(el.url.value);
    if (!url) return invalid(el.url, 'Please enter a valid website address (e.g. github.com)');
    if (links.some((l) => l.url === url)) return invalid(el.url, 'That link is already in your shortcuts');

    const host = hostOf(url);
    const fallbackName = host.split('.')[0];
    const name = el.name.value.trim() || fallbackName.charAt(0).toUpperCase() + fallbackName.slice(1);

    const link = { id: uid(), name, url };
    links.push(link);
    save();
    render();
    Api.send('POST', 'links', link);
    toggleForm(false);
    toast(`Added ${name}`, 'success');
  }

  function init() {
    links = Storage.get('links', null) ?? DEFAULT_LINKS; // loaded after the database sync
    Object.assign(el, {
      grid: $('#linkGrid'),
      form: $('#linkForm'),
      name: $('#linkName'),
      url: $('#linkUrl'),
      toggle: $('#linkAddToggle'),
    });

    el.toggle.addEventListener('click', () => toggleForm());
    $('#linkCancel').addEventListener('click', () => toggleForm(false));
    el.form.addEventListener('submit', handleSubmit);
    el.form.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleForm(false); });

    // Event delegation: one listener handles every tile's remove button
    el.grid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="remove"]');
      if (!btn) return;
      const tile = btn.closest('.link-tile');
      const removed = links.find((l) => l.id === tile.dataset.id);
      links = links.filter((l) => l.id !== tile.dataset.id);
      save();
      render();
      Api.send('DELETE', `links/${encodeURIComponent(tile.dataset.id)}`);
      if (removed) toast(`Removed ${removed.name}`, 'info');
    });

    render();
  }

  return { init };
})();

registerModule('links', Links);
