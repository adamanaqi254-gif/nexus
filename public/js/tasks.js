/* =====================================================================
   NEXUS – tasks.js
   To-do list with priorities, filters and LocalStorage persistence.

   PATTERN: "state → render"
   We keep an array of task objects (the state). Every action changes the
   array, saves it, and re-renders the list from scratch. This is the same
   idea React/Vue use, just done by hand – simple and predictable.
   ===================================================================== */

const Tasks = (() => {
  const PRIORITY_WEIGHT = { high: 3, medium: 2, low: 1 };

  /** @type {{id:string, text:string, priority:'low'|'medium'|'high', done:boolean, createdAt:number}[]} */
  let tasks = [];       // loaded in init(), after the database sync
  let filter = 'all';
  const el = {};

  /* ------------------------------- State -------------------------------- */

  function save() {
    Storage.set('tasks', tasks);
    Bus.emit('tasks:change', getStats());
  }

  function getStats() {
    const completed = tasks.filter((t) => t.done).length;
    return { total: tasks.length, completed, pending: tasks.length - completed };
  }

  function addTask(text, priority) {
    const task = { id: uid(), text, priority, done: false, createdAt: Date.now() };
    tasks.push(task);
    save();
    render();
    Api.send('POST', 'tasks', task); // save to MySQL in the background
  }

  function toggleTask(id) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.done = !task.done;
    save();
    render();
    Api.send('PATCH', `tasks/${encodeURIComponent(id)}`, { done: task.done });
  }

  function deleteTask(id) {
    tasks = tasks.filter((t) => t.id !== id);
    save();
    render();
    Api.send('DELETE', `tasks/${encodeURIComponent(id)}`);
  }

  function clearCompleted() {
    const count = tasks.filter((t) => t.done).length;
    if (!count) {
      toast('No completed tasks to clear', 'info');
      return;
    }
    tasks = tasks.filter((t) => !t.done);
    save();
    render();
    Api.send('DELETE', 'tasks/completed');
    toast(`Cleared ${count} completed task${count > 1 ? 's' : ''}`, 'success');
  }

  /**
   * Sort order: pending before done → higher priority first → newest first.
   * We sort a COPY ([...tasks]) so the saved order never changes.
   */
  function visibleTasks() {
    return [...tasks]
      .filter((t) => (filter === 'pending' ? !t.done : filter === 'completed' ? t.done : true))
      .sort((a, b) =>
        Number(a.done) - Number(b.done) ||
        PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority] ||
        b.createdAt - a.createdAt);
  }

  /* ------------------------------ Rendering ----------------------------- */

  function emptyState() {
    const copy = {
      all: ['clipboard-list', 'No tasks yet', 'Add your first task above to get started.'],
      pending: ['party-popper', 'All caught up!', 'You have no pending tasks. Enjoy the moment.'],
      completed: ['circle-dashed', 'Nothing completed yet', 'Tick off a task and it will show up here.'],
    }[filter];
    return `<li class="empty-state">
      <span class="empty-state__icon"><i data-lucide="${copy[0]}"></i></span>
      <p class="empty-state__title">${copy[1]}</p>
      <p class="empty-state__text">${copy[2]}</p>
    </li>`;
  }

  function taskHTML(t) {
    return `<li class="task ${t.done ? 'is-done' : ''}" data-id="${t.id}">
      <button class="task__check" type="button" data-action="toggle" role="checkbox"
        aria-checked="${t.done}" aria-label="Mark “${escapeHTML(t.text)}” as ${t.done ? 'not done' : 'done'}">
        <i data-lucide="check"></i>
      </button>
      <span class="task__text">${escapeHTML(t.text)}</span>
      <span class="task__meta">
        <span class="pill pill--${t.priority}">${t.priority}</span>
        <button class="icon-btn icon-btn--sm task__delete" type="button" data-action="delete" aria-label="Delete task">
          <i data-lucide="trash-2"></i>
        </button>
      </span>
    </li>`;
  }

  function renderStats() {
    const { total, completed, pending } = getStats();
    const percent = total ? Math.round((completed / total) * 100) : 0;
    el.pending.textContent = pending;
    el.done.textContent = completed;
    el.progress.style.width = `${percent}%`;
    el.progressLabel.textContent = `${percent}%`;

    const badge = $('#navTaskBadge');
    badge.textContent = pending;
    badge.hidden = pending === 0;
  }

  function render() {
    const list = visibleTasks();
    el.list.innerHTML = list.length ? list.map(taskHTML).join('') : emptyState();

    $$('#taskFilters [data-filter]').forEach((btn) => {
      const active = btn.dataset.filter === filter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    renderStats();
    refreshIcons();
  }

  /* ------------------------------- Events ------------------------------- */

  function flagInvalid(input) {
    input.classList.remove('is-invalid');
    void input.offsetWidth; // restart the shake animation
    input.classList.add('is-invalid');
    input.focus();
    setTimeout(() => input.classList.remove('is-invalid'), 600);
  }

  function bindEvents() {
    el.form.addEventListener('submit', (e) => {
      e.preventDefault(); // stop the browser from reloading the page
      const text = el.input.value.trim();
      if (!text) {
        flagInvalid(el.input);
        toast('Please type a task first', 'error');
        return;
      }
      addTask(text, el.priority.value);
      el.input.value = '';
      el.input.focus();
    });

    // EVENT DELEGATION: one listener on the <ul> handles clicks for every
    // task – including tasks added later – instead of one listener per item.
    el.list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const item = btn.closest('.task');
      const id = item.dataset.id;

      if (btn.dataset.action === 'toggle') toggleTask(id);
      if (btn.dataset.action === 'delete') {
        item.classList.add('is-removing'); // let the exit animation play
        setTimeout(() => deleteTask(id), 220);
      }
    });

    $('#taskFilters').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      filter = btn.dataset.filter;
      Storage.set('taskFilter', filter);
      render();
    });

    $('#clearCompleted').addEventListener('click', clearCompleted);
  }

  function init() {
    tasks = Storage.get('tasks', []);
    filter = Storage.get('taskFilter', 'all'); // UI preference, stays per-browser
    Object.assign(el, {
      form: $('#taskForm'),
      input: $('#taskInput'),
      priority: $('#taskPriority'),
      list: $('#taskList'),
      pending: $('#taskPendingCount'),
      done: $('#taskDoneCount'),
      progress: $('#taskProgress'),
      progressLabel: $('#taskProgressLabel'),
    });
    bindEvents();
    render();
  }

  return { init, getStats };
})();

registerModule('tasks', Tasks);
