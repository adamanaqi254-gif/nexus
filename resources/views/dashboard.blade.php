{{-- The NEXUS dashboard. Only served to logged-in users with a verified email (see routes/web.php). --}}
<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NEXUS – Personal Workspace</title>
  <meta name="description" content="NEXUS – a personal workspace dashboard with tasks, calendar, focus timer, weather and music." />
  <meta name="theme-color" content="#4F46E5" />
  <!-- CSRF token: api.js sends it with every request that changes data -->
  <meta name="csrf-token" content="{{ csrf_token() }}" />
  <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />

  <!-- Typography: Inter is a UI-focused typeface (used by Linear, Notion-style apps) -->
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />

  <!--
    Apply the saved theme + accent BEFORE the CSS paints the page.
    Without this tiny inline script, dark-mode users would see a white "flash"
    on every reload, because the main JS only runs after the HTML is parsed.
  -->
  <script>
    (function () {
      try {
        var s = JSON.parse(localStorage.getItem('nexus:settings') || '{}');
        var t = s.theme || 'light';
        if (t === 'system') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        document.documentElement.dataset.theme = t;
        if (s.accent) document.documentElement.style.setProperty('--accent', s.accent);
        if (s.baseColor) document.documentElement.style.setProperty('--base', s.baseColor);
        if (s.sidebarCollapsed) document.documentElement.classList.add('sidebar-collapsed');
        // Served by PHP? Hide the app until api.js confirms you're logged in,
        // so a logged-out visitor never sees a flash of the dashboard.
        if (location.protocol !== 'file:') document.documentElement.classList.add('is-booting');
      } catch (e) { /* storage unavailable – fall back to defaults */ }
    })();
  </script>

  <link rel="stylesheet" href="/css/base.css" />
  <link rel="stylesheet" href="/css/layout.css" />
  <link rel="stylesheet" href="/css/components.css" />

  <!-- Icons (pinned version so icons never change unexpectedly) -->
  <script src="https://unpkg.com/lucide@1.89.0/dist/umd/lucide.min.js" defer></script>

  <!-- App scripts: "defer" keeps their order and runs them after the HTML is parsed -->
  <script src="/js/storage.js" defer></script>
  <script src="/js/utils.js" defer></script>
  <script src="/js/api.js" defer></script>
  <script src="/js/settings.js" defer></script>
  <script src="/js/backgrounds.js" defer></script>
  <script src="/js/clock.js" defer></script>
  <script src="/js/weather.js" defer></script>
  <script src="/js/calendar.js" defer></script>
  <script src="/js/tasks.js" defer></script>
  <script src="/js/timer.js" defer></script>
  <script src="/js/music-synth.js" defer></script>
  <script src="/js/music-db.js" defer></script>
  <script src="/js/music-tags.js" defer></script>
  <script src="/js/music.js" defer></script>
  <script src="/js/links.js" defer></script>
  <script src="/js/quote.js" defer></script>
  <script src="/js/welcome.js" defer></script>
  <script src="/js/app.js" defer></script>
</head>

<body>
  <a class="skip-link" href="#content">Skip to content</a>

  <div class="app" id="app">

    <!-- ================= SIDEBAR ================= -->
    <aside class="sidebar" id="sidebar" aria-label="Main navigation">
      <div class="sidebar__brand">
        <div class="brand-logo" aria-hidden="true">N</div>
        <div class="brand-text">
          <span class="brand-name">NEXUS</span>
          <span class="brand-tag">Personal Workspace</span>
        </div>
      </div>

      <button class="sidebar__collapse" id="sidebarCollapse" type="button" aria-label="Collapse sidebar" title="Collapse sidebar">
        <i data-lucide="chevron-left"></i>
      </button>

      <nav class="sidebar__nav">
        <p class="nav-label">Workspace</p>
        <a class="nav-item" href="#dashboard" data-view="dashboard" data-tooltip="Dashboard">
          <i data-lucide="layout-dashboard"></i><span class="nav-item__text">Dashboard</span>
        </a>
        <a class="nav-item" href="#calendar" data-view="calendar" data-tooltip="Calendar">
          <i data-lucide="calendar-days"></i><span class="nav-item__text">Calendar</span>
        </a>
        <a class="nav-item" href="#tasks" data-view="tasks" data-tooltip="Tasks">
          <i data-lucide="list-checks"></i><span class="nav-item__text">Tasks</span>
          <span class="nav-badge" id="navTaskBadge" hidden>0</span>
        </a>
        <a class="nav-item" href="#timer" data-view="timer" data-tooltip="Focus Timer">
          <i data-lucide="timer"></i><span class="nav-item__text">Focus Timer</span>
          <span class="nav-live" id="navTimerLive" hidden></span>
        </a>
        <a class="nav-item" href="#music" data-view="music" data-tooltip="Music">
          <i data-lucide="music-2"></i><span class="nav-item__text">Music</span>
          <span class="nav-eq" id="navMusicEq" hidden><i></i><i></i><i></i></span>
        </a>

        <p class="nav-label">Preferences</p>
        <a class="nav-item" href="#settings" data-view="settings" data-tooltip="Settings">
          <i data-lucide="settings"></i><span class="nav-item__text">Settings</span>
        </a>
      </nav>

      <div class="sidebar__footer">
        <a class="user-chip" href="#settings" data-tooltip="Profile">
          <span class="avatar avatar--sm" data-avatar>F</span>
          <span class="user-chip__text">
            <span class="user-chip__name" data-username>Friend</span>
            <span class="user-chip__meta sync-status" data-sync-status data-state="local"><i class="sync-dot"></i><span>Saved in this browser</span></span>
          </span>
        </a>
        <!-- Only shown when logged in through the PHP server -->
        <button class="sidebar__logout" type="button" data-logout data-server-only hidden data-tooltip="Log out" aria-label="Log out">
          <i data-lucide="log-out"></i>
        </button>
      </div>
    </aside>
    <div class="sidebar-overlay" id="sidebarOverlay" hidden></div>

    <!-- ================= MAIN ================= -->
    <div class="main">
      <header class="topbar">
        <button class="icon-btn topbar__menu" id="menuBtn" type="button" aria-label="Open navigation" aria-controls="sidebar" aria-expanded="false">
          <i data-lucide="menu"></i>
        </button>
        <div class="topbar__title">
          <span class="topbar__crumb">Workspace</span>
          <i data-lucide="chevron-right" class="topbar__sep"></i>
          <h1 id="viewTitle">Dashboard</h1>
        </div>
        <div class="topbar__actions">
          <span class="topbar__clock" id="topbarClock" aria-hidden="true">--:--</span>
          <button class="icon-btn" id="themeToggle" type="button" aria-label="Toggle dark mode" title="Toggle dark mode">
            <span class="theme-icon theme-icon--moon"><i data-lucide="moon"></i></span>
            <span class="theme-icon theme-icon--sun"><i data-lucide="sun"></i></span>
          </button>
          <a class="avatar" href="#settings" data-avatar title="Profile & settings">F</a>
        </div>
      </header>

      <main class="content" id="content" tabindex="-1">
        <div class="grid" id="grid">

          <!-- ===== WELCOME ===== -->
          <section class="card card--welcome" data-section="dashboard" aria-labelledby="greetingHeading">
            <div class="welcome__glow" aria-hidden="true"></div>
            <!-- Change / remove the banner background (appear on hover) -->
            <div class="bg-controls">
              <button class="bg-controls__btn" type="button" data-bg-upload="banner" title="Change banner background" aria-label="Change banner background"><i data-lucide="image-plus"></i></button>
              <button class="bg-controls__btn" type="button" data-bg-remove="banner" hidden title="Remove banner background" aria-label="Remove banner background"><i data-lucide="image-off"></i></button>
            </div>
            <div class="welcome">
              <div class="welcome__content">
                <p class="welcome__date"><i data-lucide="sparkles"></i><span id="welcomeDate">—</span></p>
                <h2 class="welcome__greeting" id="greetingHeading">
                  <span id="greetingText">Hello</span>,
                  <button class="welcome__name" id="welcomeName" type="button" title="Change your name"><span data-username>Friend</span><i data-lucide="pencil"></i></button>
                </h2>
                <p class="welcome__message" id="welcomeMessage">Make today count.</p>
              </div>
              <div class="welcome__stats">
                <a class="stat" href="#tasks">
                  <span class="stat__icon"><i data-lucide="circle-check"></i></span>
                  <span class="stat__text"><strong id="statPending">0</strong><span>Pending tasks</span></span>
                </a>
                <a class="stat" href="#calendar">
                  <span class="stat__icon"><i data-lucide="calendar-clock"></i></span>
                  <span class="stat__text"><strong id="statEvents">0</strong><span>Events today</span></span>
                </a>
                <a class="stat" href="#timer">
                  <span class="stat__icon"><i data-lucide="flame"></i></span>
                  <span class="stat__text"><strong id="statFocus">0</strong><span>Focus sessions</span></span>
                </a>
              </div>
            </div>
          </section>

          <!-- ===== CLOCK ===== -->
          <section class="card card--clock" data-section="dashboard" aria-label="Local time">
            <header class="card__header">
              <div class="card__title"><i data-lucide="clock-3"></i><h2>Local Time</h2></div>
              <div class="card__actions">
                <button class="icon-btn icon-btn--sm" id="clockChange" type="button" title="Change time zone" aria-label="Change time zone" aria-expanded="false" aria-controls="clockSearch"><i data-lucide="globe"></i></button>
              </div>
            </header>

            <!-- Search a city/country: Open-Meteo geocoding returns its IANA time zone -->
            <form class="weather-search clock-search" id="clockSearch" hidden autocomplete="off">
              <div class="input-group">
                <i data-lucide="search" class="input-group__icon"></i>
                <input class="input" id="clockQuery" type="text" placeholder="City or country, then Enter" aria-label="City or country" />
              </div>
              <ul class="weather-results" id="clockResults"></ul>
            </form>

            <div class="clock">
              <div class="clock__time" aria-live="off">
                <span class="clock__hm" id="clockHM">--:--</span>
                <span class="clock__side">
                  <span class="clock__ampm" id="clockAmPm">--</span>
                  <span class="clock__sec" id="clockSec">--</span>
                </span>
              </div>
              <p class="clock__date" id="clockDate">—</p>
              <p class="clock__zone"><i data-lucide="map-pin"></i><span id="clockZone">Kuala Lumpur, Malaysia</span><span class="chip clock__offset"><span class="live-dot"></span><span id="clockOffset">GMT+8</span></span></p>
              <div class="clock__progress">
                <div class="clock__progress-head"><span>Day progress</span><span id="dayPercent">0%</span></div>
                <div class="progress"><div class="progress__bar" id="dayProgress"></div></div>
              </div>
            </div>
          </section>

          <!-- ===== TASKS ===== -->
          <section class="card card--tasks" data-section="tasks" aria-labelledby="tasksHeading">
            <header class="card__header">
              <div class="card__title"><i data-lucide="list-checks"></i><h2 id="tasksHeading">Tasks</h2></div>
              <div class="task-counts">
                <span class="chip chip--accent"><strong id="taskPendingCount">0</strong> pending</span>
                <span class="chip chip--success"><strong id="taskDoneCount">0</strong> done</span>
              </div>
            </header>

            <form class="task-form" id="taskForm" autocomplete="off">
              <div class="input-group">
                <i data-lucide="plus" class="input-group__icon"></i>
                <input class="input" id="taskInput" type="text" maxlength="140" placeholder="Add a new task…" aria-label="New task" />
              </div>
              <select class="select" id="taskPriority" aria-label="Priority">
                <option value="low">Low</option>
                <option value="medium" selected>Medium</option>
                <option value="high">High</option>
              </select>
              <button class="btn btn--primary" type="submit"><i data-lucide="plus"></i><span>Add</span></button>
            </form>

            <div class="task-toolbar">
              <div class="segmented" role="tablist" aria-label="Filter tasks" id="taskFilters">
                <button type="button" role="tab" class="segmented__btn" data-filter="all">All</button>
                <button type="button" role="tab" class="segmented__btn" data-filter="pending">Pending</button>
                <button type="button" role="tab" class="segmented__btn" data-filter="completed">Completed</button>
              </div>
              <button type="button" class="btn btn--ghost btn--sm" id="clearCompleted"><i data-lucide="eraser"></i>Clear completed</button>
            </div>

            <div class="task-progress">
              <div class="progress"><div class="progress__bar" id="taskProgress"></div></div>
              <span id="taskProgressLabel">0%</span>
            </div>

            <ul class="task-list" id="taskList" aria-live="polite"></ul>
          </section>

          <!-- ===== FOCUS TIMER ===== -->
          <section class="card card--timer" data-section="timer" aria-labelledby="timerHeading">
            <header class="card__header">
              <div class="card__title"><i data-lucide="timer"></i><h2 id="timerHeading">Focus Timer</h2></div>
              <button class="icon-btn icon-btn--sm" id="timerSoundToggle" type="button" aria-pressed="true" title="Toggle sound">
                <span class="sound-on"><i data-lucide="bell"></i></span>
                <span class="sound-off"><i data-lucide="bell-off"></i></span>
              </button>
            </header>

            <div class="segmented segmented--full" role="tablist" aria-label="Timer mode" id="timerModes">
              <button type="button" role="tab" class="segmented__btn" data-mode="focus">Focus</button>
              <button type="button" role="tab" class="segmented__btn" data-mode="short"><span>Short<span class="long-label"> Break</span></span></button>
              <button type="button" role="tab" class="segmented__btn" data-mode="long"><span>Long<span class="long-label"> Break</span></span></button>
            </div>

            <div class="timer">
              <div class="timer__ring">
                <svg viewBox="0 0 220 220" aria-hidden="true">
                  <circle class="timer__track" cx="110" cy="110" r="96" />
                  <circle class="timer__arc" id="timerArc" cx="110" cy="110" r="96" />
                </svg>
                <div class="timer__center">
                  <span class="timer__time" id="timerTime" role="timer" aria-live="off">25:00</span>
                  <span class="timer__label" id="timerLabel">Time to focus</span>
                </div>
              </div>

              <div class="timer__controls">
                <button class="icon-btn icon-btn--lg" id="timerReset" type="button" aria-label="Reset timer" title="Reset"><i data-lucide="rotate-ccw"></i></button>
                <button class="play-btn" id="timerStart" type="button" aria-label="Start timer">
                  <span class="play-btn__play"><i data-lucide="play"></i></span>
                  <span class="play-btn__pause"><i data-lucide="pause"></i></span>
                </button>
                <button class="icon-btn icon-btn--lg" id="timerSkip" type="button" aria-label="Skip to next session" title="Skip"><i data-lucide="skip-forward"></i></button>
              </div>

              <div class="timer__footer">
                <div class="timer__dots" id="timerDots" aria-label="Sessions in current cycle"></div>
                <span class="timer__today"><i data-lucide="flame"></i><strong id="timerToday">0</strong> today</span>
              </div>
            </div>
          </section>

          <!-- ===== WEATHER ===== -->
          <section class="card card--weather" data-section="dashboard" aria-labelledby="weatherHeading">
            <header class="card__header">
              <div class="card__title"><i data-lucide="cloud-sun"></i><h2 id="weatherHeading">Weather</h2></div>
              <div class="card__actions">
                <button class="icon-btn icon-btn--sm" id="weatherLocationBtn" type="button" title="Change location" aria-label="Change location"><i data-lucide="map-pin"></i></button>
                <button class="icon-btn icon-btn--sm" id="weatherRefresh" type="button" title="Refresh" aria-label="Refresh weather"><i data-lucide="refresh-cw"></i></button>
              </div>
            </header>

            <form class="weather-search" id="weatherSearch" hidden autocomplete="off">
              <div class="input-group">
                <i data-lucide="search" class="input-group__icon"></i>
                <input class="input" id="weatherQuery" type="text" placeholder="Search a city, then press Enter" aria-label="City name" />
              </div>
              <ul class="weather-results" id="weatherResults"></ul>
            </form>

            <div class="weather" id="weatherBody" data-state="loading">
              <!-- Loading -->
              <div class="weather__loading" aria-label="Loading weather">
                <div class="skeleton skeleton--circle"></div>
                <div class="skeleton skeleton--line" style="width:60%"></div>
                <div class="skeleton skeleton--line" style="width:40%"></div>
              </div>
              <!-- Error -->
              <div class="weather__error empty-state">
                <span class="empty-state__icon empty-state__icon--danger"><i data-lucide="cloud-off"></i></span>
                <p class="empty-state__title">Couldn't load weather</p>
                <p class="empty-state__text" id="weatherErrorText">Check your connection and try again.</p>
                <button class="btn btn--soft btn--sm" id="weatherRetry" type="button"><i data-lucide="rotate-ccw"></i>Retry</button>
              </div>
              <!-- Ready -->
              <div class="weather__ready">
                <div class="weather__main">
                  <span class="weather__icon" id="weatherIcon"></span>
                  <div>
                    <div class="weather__temp"><span id="weatherTemp">--</span><sup>°C</sup></div>
                    <div class="weather__desc" id="weatherDesc">—</div>
                  </div>
                </div>
                <p class="weather__loc"><i data-lucide="map-pin"></i><span id="weatherLoc">—</span></p>
                <div class="weather__stats">
                  <div class="mini-stat"><i data-lucide="droplets"></i><span class="mini-stat__value" id="weatherHumidity">--</span><span class="mini-stat__label">Humidity</span></div>
                  <div class="mini-stat"><i data-lucide="wind"></i><span class="mini-stat__value" id="weatherWind">--</span><span class="mini-stat__label">Wind</span></div>
                  <div class="mini-stat"><i data-lucide="thermometer"></i><span class="mini-stat__value" id="weatherFeels">--</span><span class="mini-stat__label">Feels like</span></div>
                </div>
                <p class="weather__updated" id="weatherUpdated"></p>
              </div>
            </div>
          </section>

          <!-- ===== DAILY QUOTE ===== -->
          <section class="card card--quote" data-section="dashboard" aria-labelledby="quoteHeading">
            <header class="card__header">
              <div class="card__title"><i data-lucide="quote"></i><h2 id="quoteHeading">Daily Quote</h2></div>
              <div class="card__actions">
                <button class="icon-btn icon-btn--sm" id="quoteAdd" type="button" title="Add your own quote" aria-label="Add your own quote" aria-expanded="false" aria-controls="quoteForm"><i data-lucide="message-square-plus"></i></button>
                <button class="icon-btn icon-btn--sm" id="quoteCopy" type="button" title="Copy quote" aria-label="Copy quote"><i data-lucide="copy"></i></button>
                <button class="icon-btn icon-btn--sm" id="quoteRefresh" type="button" title="New quote" aria-label="New quote"><i data-lucide="refresh-cw"></i></button>
              </div>
            </header>

            <!-- Add your own quote -->
            <form class="quote-form" id="quoteForm" hidden autocomplete="off" novalidate>
              <textarea class="input quote-form__text" id="quoteFormText" rows="3" maxlength="300" placeholder="Write a quote that inspires you…" aria-label="Quote text" required></textarea>
              <div class="quote-form__row">
                <input class="input" id="quoteFormAuthor" type="text" maxlength="100" placeholder="Author (optional)" aria-label="Author" />
                <button class="btn btn--ghost btn--sm" type="button" id="quoteFormCancel">Cancel</button>
                <button class="btn btn--primary btn--sm" type="submit"><i data-lucide="plus"></i>Add</button>
              </div>
            </form>

            <figure class="quote" id="quoteFigure">
              <blockquote class="quote__text" id="quoteText">…</blockquote>
              <figcaption class="quote__author" id="quoteAuthor">—</figcaption>
              <div class="quote__mine" id="quoteMine" hidden>
                <span class="chip chip--accent"><i data-lucide="user-round"></i>Your quote</span>
                <button class="icon-btn icon-btn--sm" id="quoteDelete" type="button" title="Delete this quote" aria-label="Delete this quote"><i data-lucide="trash-2"></i></button>
              </div>
            </figure>
          </section>

          <!-- ===== CALENDAR ===== -->
          <section class="card card--calendar" data-section="calendar" aria-labelledby="calendarHeading">
            <header class="card__header">
              <div class="card__title"><i data-lucide="calendar-days"></i><h2 id="calendarHeading">Calendar</h2></div>
              <div class="card__actions">
                <button class="btn btn--ghost btn--sm" id="calToday" type="button">Today</button>
                <button class="icon-btn icon-btn--sm" id="calPrev" type="button" aria-label="Previous month"><i data-lucide="chevron-left"></i></button>
                <button class="icon-btn icon-btn--sm" id="calNext" type="button" aria-label="Next month"><i data-lucide="chevron-right"></i></button>
              </div>
            </header>

            <div class="calendar">
              <div class="calendar__month">
                <p class="calendar__label" id="calLabel" aria-live="polite">—</p>
                <div class="calendar__weekdays" aria-hidden="true">
                  <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
                </div>
                <div class="calendar__grid" id="calGrid" role="grid"></div>
              </div>

              <div class="calendar__day">
                <div class="calendar__day-head">
                  <div><p class="calendar__day-eyebrow" id="calDayEyebrow">Selected day</p><p class="calendar__day-label" id="calDayLabel">—</p></div>
                  <span class="chip" id="calDayCount">0 events</span>
                </div>
                <ul class="event-list" id="eventList"></ul>
                <form class="event-form" id="eventForm" autocomplete="off">
                  <input class="input" id="eventTitle" type="text" maxlength="80" placeholder="New event…" aria-label="Event title" />
                  <div class="event-form__row">
                    <input class="input" id="eventTime" type="time" aria-label="Event time (optional)" />
                    <button class="btn btn--primary" type="submit"><i data-lucide="plus"></i><span>Add</span></button>
                  </div>
                </form>
              </div>
            </div>
          </section>

          <!-- ===== MUSIC ===== -->
          <section class="card card--music" data-section="music" aria-labelledby="musicHeading">
            <header class="card__header">
              <div class="card__title"><i data-lucide="music-2"></i><h2 id="musicHeading">Music</h2></div>
              <div class="card__actions">
                <button class="icon-btn icon-btn--sm" type="button" data-bg-upload="music" title="Change music background" aria-label="Change music background"><i data-lucide="image-plus"></i></button>
                <button class="icon-btn icon-btn--sm" type="button" data-bg-remove="music" hidden title="Remove music background" aria-label="Remove music background"><i data-lucide="image-off"></i></button>
                <label class="btn btn--soft btn--sm" for="musicUpload" title="Add your own audio files">
                  <i data-lucide="upload"></i><span>Add audio</span>
                </label>
                <input type="file" id="musicUpload" accept="audio/*" multiple hidden />
              </div>
            </header>

            <!-- Player + playlist share one panel (a frosted glass panel when a background photo is set) -->
            <div class="music__body">
            <div class="player">
              <div class="player__now">
                <div class="player__cover" id="playerCover">
                  <i data-lucide="music"></i>
                  <span class="player__eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                </div>
                <div class="player__info">
                  <p class="player__title" id="playerTitle">—</p>
                  <p class="player__artist" id="playerArtist">—</p>
                  <p class="player__status" id="playerStatus"></p>
                </div>
              </div>

              <div class="player__progress">
                <input type="range" class="range" id="playerSeek" min="0" max="1000" value="0" step="1" aria-label="Seek" />
                <div class="player__times"><span id="playerCurrent">0:00</span><span id="playerDuration">0:00</span></div>
              </div>

              <div class="player__controls">
                <button class="icon-btn" id="playerShuffle" type="button" aria-pressed="false" title="Shuffle" aria-label="Shuffle"><i data-lucide="shuffle"></i></button>
                <button class="icon-btn icon-btn--lg" id="playerPrev" type="button" aria-label="Previous track"><i data-lucide="skip-back"></i></button>
                <button class="play-btn play-btn--md" id="playerPlay" type="button" aria-label="Play">
                  <span class="play-btn__play"><i data-lucide="play"></i></span>
                  <span class="play-btn__pause"><i data-lucide="pause"></i></span>
                  <span class="play-btn__spin"><i data-lucide="loader-circle"></i></span>
                </button>
                <button class="icon-btn icon-btn--lg" id="playerNext" type="button" aria-label="Next track"><i data-lucide="skip-forward"></i></button>
                <button class="icon-btn" id="playerRepeat" type="button" aria-pressed="false" title="Repeat track" aria-label="Repeat track"><i data-lucide="repeat-1"></i></button>
              </div>

              <div class="player__volume">
                <button class="icon-btn icon-btn--sm" id="playerMute" type="button" aria-label="Mute">
                  <span class="vol-on"><i data-lucide="volume-2"></i></span>
                  <span class="vol-off"><i data-lucide="volume-x"></i></span>
                </button>
                <input type="range" class="range" id="playerVolume" min="0" max="100" value="70" aria-label="Volume" />
                <span class="player__vol-value" id="playerVolumeValue">70%</span>
              </div>
            </div>

            <div class="playlist">
              <p class="playlist__label">Up next</p>
              <ul class="playlist__list" id="playlist"></ul>
            </div>
            </div>
            <audio id="audio" preload="metadata"></audio>
          </section>

          <!-- ===== QUICK LINKS ===== -->
          <section class="card card--links" data-section="dashboard" aria-labelledby="linksHeading">
            <header class="card__header">
              <div class="card__title"><i data-lucide="link-2"></i><h2 id="linksHeading">Quick Links</h2></div>
              <button class="btn btn--soft btn--sm" id="linkAddToggle" type="button" aria-expanded="false" aria-controls="linkForm"><i data-lucide="plus"></i><span>Add link</span></button>
            </header>

            <form class="link-form" id="linkForm" hidden autocomplete="off" novalidate>
              <input class="input" id="linkName" type="text" maxlength="30" placeholder="Name (optional)" aria-label="Website name" />
              <input class="input" id="linkUrl" type="text" placeholder="example.com" aria-label="Website URL" />
              <div class="link-form__actions">
                <button class="btn btn--ghost btn--sm" type="button" id="linkCancel">Cancel</button>
                <button class="btn btn--primary btn--sm" type="submit">Save</button>
              </div>
            </form>

            <div class="links" id="linkGrid"></div>
          </section>

          <!-- ===== SETTINGS (only visible in the Settings view) ===== -->
          <section class="card card--settings" data-section="settings" data-dashboard="false" aria-labelledby="settingsHeading">
            <header class="card__header">
              <div class="card__title"><i data-lucide="settings"></i><h2 id="settingsHeading">Settings</h2></div>
            </header>

            <div class="settings">
              <p class="settings__group">Account</p>

              <!-- Account: only when logged in through the PHP server -->
              <div class="setting" data-server-only hidden>
                <div class="setting__info">
                  <h3>Signed in as <span id="accountUsername">—</span></h3>
                  <p id="accountEmail">—</p>
                </div>
                <div class="setting__control">
                  <button class="btn btn--ghost btn--sm" type="button" data-logout><i data-lucide="log-out"></i>Log out</button>
                </div>
              </div>

              <!-- Change password (PUT /api/password). The form opens below the row. -->
              <div class="setting setting--stack" data-server-only hidden>
                <div class="setting__info">
                  <h3>Password</h3>
                  <p>Other devices are logged out after you change it.</p>
                </div>
                <div class="setting__control">
                  <button class="btn btn--ghost btn--sm" type="button" id="passwordToggle" aria-expanded="false" aria-controls="passwordForm">
                    <i data-lucide="key-round"></i>Change password
                  </button>
                </div>

                <form class="password-form" id="passwordForm" novalidate hidden>
                  <label class="password-form__field">
                    <span>Current password</span>
                    <input class="input" type="password" name="current_password" autocomplete="current-password" required />
                  </label>
                  <label class="password-form__field">
                    <span>New password</span>
                    <input class="input" type="password" name="password" autocomplete="new-password" maxlength="72" required />
                  </label>
                  <label class="password-form__field">
                    <span>Repeat new password</span>
                    <input class="input" type="password" name="password_confirmation" autocomplete="new-password" maxlength="72" required />
                  </label>
                  <ul class="password-form__rules" aria-label="Password rules">
                    <li data-rule="length"><i data-lucide="check"></i>8+ characters</li>
                    <li data-rule="letter"><i data-lucide="check"></i>A letter</li>
                    <li data-rule="number"><i data-lucide="check"></i>A number</li>
                    <li data-rule="match"><i data-lucide="check"></i>Both new passwords match</li>
                  </ul>
                  <p class="password-form__error" role="alert" hidden></p>
                  <div class="password-form__actions">
                    <label class="password-form__show"><input type="checkbox" id="passwordShow" /> Show passwords</label>
                    <button class="btn btn--ghost btn--sm" type="button" id="passwordCancel">Cancel</button>
                    <button class="btn btn--primary btn--sm" type="submit" id="passwordSave"><i data-lucide="check"></i>Save password</button>
                  </div>
                </form>
              </div>

              <div class="setting">
                <div class="setting__info">
                  <h3>Profile picture</h3>
                  <p>JPG, PNG, WebP or GIF up to 5 MB. Cropped to a square.</p>
                </div>
                <div class="setting__control">
                  <span class="avatar avatar--lg" data-avatar id="avatarPreview">F</span>
                  <label class="btn btn--soft btn--sm" for="avatarInput"><i data-lucide="upload"></i>Upload</label>
                  <input type="file" id="avatarInput" accept="image/jpeg,image/png,image/webp,image/gif" class="sr-only" />
                  <button class="btn btn--ghost btn--sm" type="button" id="avatarRemove" hidden><i data-lucide="trash-2"></i>Remove</button>
                </div>
              </div>

              <div class="setting">
                <div class="setting__info">
                  <h3>Display name</h3>
                  <p>Used in your greeting and profile.</p>
                </div>
                <div class="setting__control">
                  <input class="input" id="settingName" type="text" maxlength="24" placeholder="Your name" />
                </div>
              </div>

              <p class="settings__group">Appearance</p>

              <div class="setting">
                <div class="setting__info">
                  <h3>Theme</h3>
                  <p>Choose light, dark, or follow your system.</p>
                </div>
                <div class="setting__control">
                  <div class="segmented" id="settingTheme" role="radiogroup" aria-label="Theme">
                    <button type="button" class="segmented__btn" data-theme-value="light" role="radio"><i data-lucide="sun"></i>Light</button>
                    <button type="button" class="segmented__btn" data-theme-value="dark" role="radio"><i data-lucide="moon"></i>Dark</button>
                    <button type="button" class="segmented__btn" data-theme-value="system" role="radio"><i data-lucide="monitor"></i>System</button>
                  </div>
                </div>
              </div>

              <div class="setting">
                <div class="setting__info">
                  <h3>Accent colour</h3>
                  <p>Used for buttons, highlights and progress.</p>
                </div>
                <div class="setting__control">
                  <div class="swatches" id="accentSwatches" role="radiogroup" aria-label="Accent colour"></div>
                  <label class="color-picker" title="Custom colour">
                    <input type="color" id="accentCustom" value="#4F46E5" aria-label="Custom accent colour" />
                    <i data-lucide="pipette"></i>
                  </label>
                </div>
              </div>

              <div class="setting">
                <div class="setting__info">
                  <h3>Base colour</h3>
                  <p>The deep colour of the sidebar, welcome banner and avatar. Very light picks are darkened so white text stays readable.</p>
                </div>
                <div class="setting__control">
                  <div class="swatches" id="baseSwatches" role="radiogroup" aria-label="Base colour"></div>
                  <label class="color-picker" id="basePicker" title="Custom colour">
                    <input type="color" id="baseCustom" value="#1E1B4B" aria-label="Custom base colour" />
                    <i data-lucide="pipette"></i>
                  </label>
                </div>
              </div>

              <div class="setting">
                <div class="setting__info">
                  <h3>Banner background</h3>
                  <p>A photo behind your "Good morning" greeting. JPG, PNG, WebP or GIF up to 10 MB.</p>
                </div>
                <div class="setting__control">
                  <span class="bg-preview bg-preview--banner" data-bg-preview="banner" aria-hidden="true"></span>
                  <button class="btn btn--soft btn--sm" type="button" data-bg-upload="banner"><i data-lucide="upload"></i>Upload</button>
                  <button class="btn btn--ghost btn--sm" type="button" data-bg-remove="banner" hidden><i data-lucide="trash-2"></i>Remove</button>
                </div>
              </div>

              <div class="setting">
                <div class="setting__info">
                  <h3>Music background</h3>
                  <p>A photo behind the music player. The cover art still follows each song.</p>
                </div>
                <div class="setting__control">
                  <span class="bg-preview bg-preview--music" data-bg-preview="music" aria-hidden="true"></span>
                  <button class="btn btn--soft btn--sm" type="button" data-bg-upload="music"><i data-lucide="upload"></i>Upload</button>
                  <button class="btn btn--ghost btn--sm" type="button" data-bg-remove="music" hidden><i data-lucide="trash-2"></i>Remove</button>
                </div>
              </div>

              <p class="settings__group">Time &amp; content</p>

              <div class="setting">
                <div class="setting__info">
                  <h3>Time zone</h3>
                  <p><span id="timezoneLabel">Kuala Lumpur, Malaysia</span> · <span id="timezoneInfo">Asia/Kuala_Lumpur (GMT+8)</span></p>
                </div>
                <div class="setting__control">
                  <button class="btn btn--soft btn--sm" type="button" id="timezoneChange"><i data-lucide="globe"></i>Change location</button>
                  <button class="btn btn--ghost btn--sm" type="button" id="timezoneDevice" title="Use the time zone your computer is set to"><i data-lucide="laptop"></i>Use device</button>
                </div>
              </div>

              <div class="setting setting--stack">
                <div class="setting__info">
                  <h3>Daily quote</h3>
                  <p>Show quotes from the built-in collection, your own, or both.</p>
                </div>
                <div class="setting__control">
                  <div class="segmented" id="settingQuoteSource" role="radiogroup" aria-label="Quote source">
                    <button type="button" class="segmented__btn" data-quote-source="all" role="radio">All quotes</button>
                    <button type="button" class="segmented__btn" data-quote-source="mine" role="radio">Mine only</button>
                  </div>
                </div>
                <ul class="my-quotes" id="myQuotes"></ul>
              </div>

              <p class="settings__group">Preferences</p>

              <div class="setting">
                <div class="setting__info">
                  <h3>Timer sound</h3>
                  <p>Play a chime when a focus session or break ends.</p>
                </div>
                <div class="setting__control">
                  <label class="switch">
                    <input type="checkbox" id="settingSound" />
                    <span class="switch__track"><span class="switch__thumb"></span></span>
                  </label>
                </div>
              </div>

              <div class="setting">
                <div class="setting__info">
                  <h3>Desktop notifications</h3>
                  <p id="notifyStatus">Get notified when the timer ends while you're in another tab.</p>
                </div>
                <div class="setting__control">
                  <button class="btn btn--ghost btn--sm" id="notifyBtn" type="button"><i data-lucide="bell-ring"></i>Enable</button>
                </div>
              </div>

              <div class="setting">
                <div class="setting__info">
                  <h3>Data storage</h3>
                  <p id="storageStatus">Checking connection…</p>
                </div>
                <div class="setting__control">
                  <span class="chip sync-status" data-sync-status data-state="local"><i class="sync-dot"></i><span>Saved in this browser</span></span>
                </div>
              </div>

              <div class="setting setting--danger">
                <div class="setting__info">
                  <h3>Reset workspace</h3>
                  <p>Delete all tasks, events, links, quotes, uploaded audio, profile picture and preferences. Your account is kept.</p>
                </div>
                <div class="setting__control">
                  <button class="btn btn--danger btn--sm" id="resetAll" type="button"><i data-lucide="trash-2"></i>Reset everything</button>
                </div>
              </div>
            </div>
          </section>

        </div>
      </main>
    </div>
  </div>

  <!-- Toast notifications are injected here -->
  <div class="toast-region" id="toastRegion" aria-live="polite" aria-atomic="false"></div>
</body>
</html>
