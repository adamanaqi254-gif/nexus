/* =====================================================================
   NEXUS – quote.js
   Random motivational quote with refresh, copy, and YOUR OWN quotes.

   DESIGN DECISIONS
   - The built-in quotes live in this file instead of coming from an API.
     Free quote APIs often break, rate-limit, or block browser requests
     (CORS). A local list is instant, works offline and never fails.
   - Your own quotes are saved like tasks: LocalStorage first (instant UI),
     then MySQL through /api/quotes. Settings → "Daily quote" chooses
     whether the card mixes them with the built-in ones or shows only yours.
   ===================================================================== */

const Quote = (() => {
  const BUILT_IN = [
    ['The secret of getting ahead is getting started.', 'Mark Twain'],
    ['It always seems impossible until it\'s done.', 'Nelson Mandela'],
    ['Simplicity is the ultimate sophistication.', 'Leonardo da Vinci'],
    ['Well done is better than well said.', 'Benjamin Franklin'],
    ['The best way to predict the future is to invent it.', 'Alan Kay'],
    ['First, solve the problem. Then, write the code.', 'John Johnson'],
    ['Quality is not an act, it is a habit.', 'Will Durant'],
    ['You don\'t have to be great to start, but you have to start to be great.', 'Zig Ziglar'],
    ['Focus is a matter of deciding what things you\'re not going to do.', 'John Carmack'],
    ['Done is better than perfect.', 'Sheryl Sandberg'],
    ['The only way to do great work is to love what you do.', 'Steve Jobs'],
    ['Whether you think you can or you think you can\'t, you\'re right.', 'Henry Ford'],
    ['Action is the foundational key to all success.', 'Pablo Picasso'],
    ['Learning never exhausts the mind.', 'Leonardo da Vinci'],
    ['Programs must be written for people to read, and only incidentally for machines to execute.', 'Harold Abelson'],
    ['Small deeds done are better than great deeds planned.', 'Peter Marshall'],
    ['Energy and persistence conquer all things.', 'Benjamin Franklin'],
    ['What we fear doing most is usually what we most need to do.', 'Tim Ferriss'],
    ['Success is the sum of small efforts, repeated day in and day out.', 'Robert Collier'],
    ['Make it work, make it right, make it fast.', 'Kent Beck'],
    ['The future depends on what you do today.', 'Mahatma Gandhi'],
    ['Discipline is the bridge between goals and accomplishment.', 'Jim Rohn'],
    ['Do what you can, with what you have, where you are.', 'Theodore Roosevelt'],
    ['Talk is cheap. Show me the code.', 'Linus Torvalds'],
    ['Believe you can and you\'re halfway there.', 'Theodore Roosevelt'],
  ].map(([text, author]) => ({ text, author, mine: false }));

  let mine = [];        // [{ id, text, author }] – the user's own quotes
  let current = null;   // the quote object on screen
  const el = {};

  const save = () => Storage.set('quotes', mine);

  /** The pool the random picker draws from, depending on Settings. */
  function pool() {
    const own = mine.map((q) => ({ ...q, mine: true }));
    if (Settings.get('quoteSource') === 'mine' && own.length) return own;
    return [...BUILT_IN, ...own];
  }

  /** Pick a random quote that's different from the one on screen. */
  function pick() {
    const list = pool();
    if (list.length < 2) return list[0];
    let q;
    do { q = list[Math.floor(Math.random() * list.length)]; } while (q.text === current?.text);
    return q;
  }

  function render(q) {
    current = q;
    el.text.textContent = q.text;
    el.author.textContent = q.author;
    el.mine.hidden = !q.mine;
    el.figure.classList.remove('is-changing');
  }

  function show(animate = true, quote = pick()) {
    if (!animate) return render(quote);
    el.figure.classList.add('is-changing'); // fade out…
    setTimeout(() => render(quote), 220);   // …swap text, fade back in
  }

  async function copy() {
    const value = `“${current.text}” — ${current.author}`;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard API needs a secure context; fall back to a hidden textarea
      const ta = Object.assign(document.createElement('textarea'), { value });
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (!ok) return toast('Could not copy quote', 'error');
    }
    toast('Quote copied to clipboard', 'success');
  }

  /* ----------------------------- Your quotes ---------------------------- */
  function openForm() {
    el.form.hidden = false;
    el.addBtn.setAttribute('aria-expanded', 'true');
    el.formText.focus();
  }

  function closeForm() {
    el.form.hidden = true;
    el.addBtn.setAttribute('aria-expanded', 'false');
    el.form.reset();
  }

  function add(text, author) {
    const quote = {
      id: uid(),
      text: text.slice(0, 300),
      // No author typed → it's yours, so use your display name
      author: (author || Settings.get('displayName') || 'Me').slice(0, 100),
    };
    mine.push(quote);
    save();
    Api.send('POST', 'quotes', quote);
    renderList();
    show(true, { ...quote, mine: true }); // show the new quote straight away
    toast('Quote added', 'success');
  }

  function remove(id) {
    const quote = mine.find((q) => q.id === id);
    if (!quote) return;
    mine = mine.filter((q) => q.id !== id);
    save();
    Api.send('DELETE', `quotes/${encodeURIComponent(id)}`);
    renderList();
    if (current?.id === id) show(true); // the deleted quote was on screen
    toast('Quote deleted', 'info');
  }

  /** The "My quotes" list in Settings. */
  function renderList() {
    if (!el.list) return;
    if (!mine.length) {
      el.list.innerHTML = '<li class="my-quotes__empty">You haven’t added any quotes yet. Use the + button on the Daily Quote card.</li>';
      return;
    }
    el.list.innerHTML = mine.map((q) => `
      <li class="my-quote">
        <div class="my-quote__body">
          <p class="my-quote__text">“${escapeHTML(q.text)}”</p>
          <p class="my-quote__author">— ${escapeHTML(q.author)}</p>
        </div>
        <button class="icon-btn icon-btn--sm" type="button" data-delete-quote="${escapeHTML(q.id)}" title="Delete quote" aria-label="Delete quote"><i data-lucide="trash-2"></i></button>
      </li>`).join('');
    refreshIcons();
  }

  function init() {
    mine = Storage.get('quotes', []);

    el.figure = $('#quoteFigure');
    el.text = $('#quoteText');
    el.author = $('#quoteAuthor');
    el.mine = $('#quoteMine');
    el.addBtn = $('#quoteAdd');
    el.form = $('#quoteForm');
    el.formText = $('#quoteFormText');
    el.formAuthor = $('#quoteFormAuthor');
    el.list = $('#myQuotes');

    $('#quoteRefresh').addEventListener('click', () => show(true));
    $('#quoteCopy').addEventListener('click', copy);
    el.addBtn.addEventListener('click', () => (el.form.hidden ? openForm() : closeForm()));
    $('#quoteFormCancel').addEventListener('click', closeForm);
    el.form.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeForm(); });
    el.form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = el.formText.value.trim().replace(/^["“]|["”]$/g, ''); // we add the quote marks ourselves
      if (text.length < 3) {
        toast('Please write a quote first', 'error');
        el.formText.focus();
        return;
      }
      add(text, el.formAuthor.value.trim());
      closeForm();
    });

    $('#quoteDelete').addEventListener('click', () => current?.id && remove(current.id));
    el.list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-delete-quote]');
      if (btn) remove(btn.dataset.deleteQuote);
    });

    // Switching "All quotes" ↔ "Mine only" picks a new quote from the new pool
    let source = Settings.get('quoteSource');
    Bus.on('settings:change', (s) => {
      if (s.quoteSource === source) return;
      source = s.quoteSource;
      if (source === 'mine' && !mine.length) toast('Add a quote first – showing all quotes until then', 'info', 3500);
      show(true);
    });

    renderList();
    show(false);
  }

  return { init };
})();

registerModule('quote', Quote);
