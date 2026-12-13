/* =====================================================================
   NEXUS – welcome.js
   The hero card: time-based greeting, date, a daily motivational
   message, and live stats pulled from other widgets.

   This file loads LAST (see index.html) so the widgets it reads from
   (Tasks, Calendar, Timer) already exist when it starts.
   ===================================================================== */

const Welcome = (() => {
  const MESSAGES = [
    'Small steps every day add up to big results.',
    'Focus on progress, not perfection.',
    'One task at a time. You\'ve got this.',
    'Clear mind, clear desk, clear goals.',
    'Do the hard thing first — the rest gets easier.',
    'Consistency beats intensity. Show up today.',
    'Your future self will thank you for today\'s effort.',
    'Make it work, then make it beautiful.',
    'Deep work today, fewer worries tomorrow.',
    'Start where you are. Use what you have.',
    'Discipline is choosing what you want most over what you want now.',
    'A little progress each day adds up.',
  ];

  /** Pick a greeting based on the Malaysian hour (0–23). */
  function greetingFor(hour) {
    if (hour >= 5 && hour < 12) return 'Good morning';
    if (hour >= 12 && hour < 17) return 'Good afternoon';
    if (hour >= 17 && hour < 22) return 'Good evening';
    return 'Burning the midnight oil';
  }

  /**
   * Same message for the whole day, different every day:
   * we use the "day number" since 1970 as an index into the list.
   */
  function messageOfTheDay() {
    const z = getZonedParts();
    const dayNumber = Math.floor(Date.UTC(z.year, z.month - 1, z.day) / 86400000);
    return MESSAGES[dayNumber % MESSAGES.length];
  }

  function renderGreeting(z = getZonedParts()) {
    $('#greetingText').textContent = greetingFor(z.hour);
    $('#welcomeDate').textContent = Clock.formatDate();
    $('#welcomeMessage').textContent = messageOfTheDay();
  }

  /** Read the numbers from each widget's public API. */
  function renderStats() {
    if (typeof Tasks !== 'undefined') $('#statPending').textContent = Tasks.getStats().pending;
    if (typeof Calendar !== 'undefined') $('#statEvents').textContent = Calendar.countFor(todayKey());
    if (typeof Timer !== 'undefined') $('#statFocus').textContent = Timer.getTodaySessions();
  }

  function init() {
    renderGreeting();
    renderStats();

    // Stay up to date without polling: react to other widgets' events
    Bus.on('clock:minute', renderGreeting);
    Bus.on('clock:day', () => { renderGreeting(); renderStats(); });
    Bus.on('tasks:change', renderStats);
    Bus.on('events:change', renderStats);
    Bus.on('timer:session', renderStats);
  }

  return { init };
})();

registerModule('welcome', Welcome);
