/* =====================================================================
   NEXUS – app.js
   The "controller" that boots the dashboard:
   1. starts every registered widget (each one isolated in try/catch)
   2. handles navigation between views using the URL hash (#tasks, …)
   3. controls the collapsible sidebar (desktop) / drawer (mobile)

   WHY HASH-BASED NAVIGATION?
   Using <a href="#tasks"> means the browser's Back button, reloads and
   bookmarks all work for free – without a server or a framework router.
   ===================================================================== */

const App = (() => {
  const VIEWS = {
    dashboard: 'Dashboard',
    calendar: 'Calendar',
    tasks: 'Tasks',
    timer: 'Focus Timer',
    music: 'Music',
    settings: 'Settings',
  };

  const root = document.documentElement;
  let currentView = null;

  /* ------------------------------ Views ------------------------------ */

  /**
   * Show the cards that belong to a view.
   * - "dashboard" shows every card except those marked data-dashboard="false"
   * - any other view shows only the card whose data-section matches,
   *   in a wider single-column "focus" layout.
   * The SAME card elements are reused, so widget state is never duplicated.
   */
  function showView(view) {
    if (!VIEWS[view]) view = 'dashboard';
    const grid = $('#grid');
    const isFocus = view !== 'dashboard';
    grid.classList.toggle('is-focus', isFocus);

    let index = 0;
    $$('.card', grid).forEach((card) => {
      const visible = isFocus ? card.dataset.section === view : card.dataset.dashboard !== 'false';
      card.hidden = !visible;
      card.classList.remove('animate-in');
      if (visible) {
        card.style.setProperty('--i', index++);
        void card.offsetWidth; // force reflow so the entrance animation restarts
        card.classList.add('animate-in');
      }
    });

    $$('.nav-item').forEach((link) => {
      const active = link.dataset.view === view;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    $('#viewTitle').textContent = VIEWS[view];
    if (currentView !== null) window.scrollTo({ top: 0, behavior: 'smooth' });
    currentView = view;
    closeDrawer();
    Bus.emit('view:change', view);
  }

  function handleHashChange() {
    const view = location.hash.slice(1);
    // Ignore hashes that aren't views (e.g. the "#content" skip link)
    if (VIEWS[view]) showView(view);
    else if (!view) showView('dashboard');
  }

  /* ----------------------------- Sidebar ----------------------------- */
  const isMobile = () => window.matchMedia('(max-width: 1024px)').matches;

  function openDrawer() {
    root.classList.add('sidebar-open');
    $('#sidebarOverlay').hidden = false;
    $('#menuBtn').setAttribute('aria-expanded', 'true');
    $('.nav-item.is-active')?.focus();
  }

  function closeDrawer() {
    if (!root.classList.contains('sidebar-open')) return;
    root.classList.remove('sidebar-open');
    $('#sidebarOverlay').hidden = true;
    $('#menuBtn').setAttribute('aria-expanded', 'false');
  }

  function updateCollapseLabel() {
    const collapsed = root.classList.contains('sidebar-collapsed');
    const btn = $('#sidebarCollapse');
    const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }

  function initSidebar() {
    $('#sidebarCollapse').addEventListener('click', () => {
      Settings.set({ sidebarCollapsed: !root.classList.contains('sidebar-collapsed') });
      updateCollapseLabel();
    });
    updateCollapseLabel();

    $('#menuBtn').addEventListener('click', openDrawer);
    $('#sidebarOverlay').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeDrawer();
    });
    // If the window grows past the mobile breakpoint, make sure the drawer is closed
    window.addEventListener('resize', () => { if (!isMobile()) closeDrawer(); });
  }

  /* ------------------------------ Boot ------------------------------- */
  async function init() {
    // 1. Load data from MySQL into the local cache (falls back to browser-only mode).
    //    Widgets start AFTER this, so they read fresh data from the database.
    try {
      await Api.connect();
    } catch (err) {
      console.error('[NEXUS] Could not load data from the server:', err); // keep going with the local cache
    }

    // 2. Start every widget. One failing widget must not break the others.
    // Promise.resolve() lets us catch errors from both normal and async init() functions.
    Modules.forEach(({ name, module }) => {
      const fail = (err) => console.error(`[NEXUS] The "${name}" widget failed to start:`, err);
      try {
        Promise.resolve(module.init()).catch(fail);
      } catch (err) {
        fail(err);
      }
    });

    initSidebar();
    window.addEventListener('hashchange', handleHashChange);
    showView(location.hash.slice(1));
    refreshIcons();

    // 3. Logged in and rendered: reveal the app (hidden by the <head> script)
    root.classList.remove('is-booting');

    // First sign-up on this database adopts the data made before accounts existed
    if (sessionStorage.getItem('nexus:welcome') === 'claimed') {
      sessionStorage.removeItem('nexus:welcome');
      toast('Welcome! Your existing tasks, events and settings are now linked to your account.', 'success', 5000);
    }
  }

  document.addEventListener('DOMContentLoaded', init);

  return { showView, get currentView() { return currentView; } };
})();
