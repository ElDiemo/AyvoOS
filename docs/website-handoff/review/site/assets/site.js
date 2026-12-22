// AYVO marketing site — progressive enhancement only; every page works without it.
// 1. The footer year. 2. Switching the language keeps the section being read: the language
//    links get the id of the section at the top of the viewport (the same ids on every page).
(() => {
  const year = document.querySelector('[data-year]');
  if (year) year.textContent = String(new Date().getFullYear());

  const sections = Array.from(document.querySelectorAll('main section[id]'));
  const current = () => {
    let id = '';
    for (const s of sections) {
      if (s.getBoundingClientRect().top <= 140) id = s.id;
    }
    return id;
  };
  for (const link of document.querySelectorAll('a[data-lang]')) {
    link.addEventListener('click', () => {
      const id = current();
      const url = new URL(link.getAttribute('href'), window.location.href);
      url.hash = id && id !== 'top' ? id : '';
      link.setAttribute('href', url.pathname + url.hash);
    });
  }
})();

// Design proposal (expanded site): menus and the enquiry form. Progressive enhancement only.
(() => {
  // One navigation menu open at a time; Escape or a click outside closes it.
  const menus = Array.from(
    document.querySelectorAll('details[data-navmenu], details[data-langmenu]'),
  );
  const closeAll = (except) => {
    for (const m of menus) if (m !== except) m.open = false;
  };
  for (const m of menus) m.addEventListener('toggle', () => m.open && closeAll(m));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closeAll(null);
  });
  document.addEventListener('click', (ev) => {
    if (!menus.some((m) => m.contains(ev.target))) closeAll(null);
  });

  // The enquiry form (ADR 0054): the area from the link (?area=…), rooms for hotels, otherwise the
  // size of the operation; checked here for convenience, decided by the server. "Received" is shown
  // only after the server stored the enquiry (202); every other answer keeps the input.
  const form = document.querySelector('form[data-enquiry]');
  if (!form) return;
  const area = form.querySelector('#f-segment');
  const fromLink = new URLSearchParams(window.location.search).get('area');
  if (fromLink && area.querySelector(`option[value="${CSS.escape(fromLink)}"]`))
    area.value = fromLink;
  const sync = () => form.setAttribute('data-area', area.value || '');
  area.addEventListener('change', sync);
  sync();

  const status = form.querySelector('[data-form-status]');
  const button = form.querySelector('button[type=submit]');
  const tokenField = form.querySelector('input[name=token]');
  const showStatus = (message) => {
    status.textContent = message;
    status.hidden = !message;
  };
  const setError = (field, message) => {
    const box = form.querySelector(`[data-field="${field.id}"]`);
    const err = form.querySelector(`#${field.id}-err`);
    if (!box || !err) return;
    if (message) {
      box.setAttribute('data-invalid', '');
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', `${field.id}-err`);
      err.textContent = message;
      err.hidden = false;
    } else {
      box.removeAttribute('data-invalid');
      field.removeAttribute('aria-invalid');
      err.hidden = true;
    }
  };

  // The time-trap token: fetched when the page opens, renewed when the server says it expired.
  let tokenAt = 0;
  const fetchToken = async () => {
    const r = await fetch('/enquiry/token', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!r.ok) throw new Error('token');
    tokenField.value = (await r.json()).token;
    tokenAt = Date.now();
  };
  fetchToken().catch(() => {});

  const messageFor = (name, code) => {
    if (name === 'privacy') return form.dataset.errPrivacy;
    if (name === 'email' && code === 'invalid') return form.dataset.errEmail;
    if (code === 'too_long' || code === 'invalid') return form.dataset.errInvalid;
    return form.dataset.errRequired;
  };

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    let first = null;
    for (const field of form.querySelectorAll('[required]')) {
      let message = '';
      if (field.type === 'checkbox' && !field.checked) message = form.dataset.errPrivacy;
      else if (field.type !== 'checkbox' && !field.value.trim()) message = form.dataset.errRequired;
      else if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(field.value.trim()))
        message = form.dataset.errEmail;
      setError(field, message);
      if (message && !first) first = field;
    }
    if (first) {
      showStatus(form.dataset.errCheck);
      first.focus();
      return;
    }
    button.disabled = true;
    showStatus(form.dataset.sending);
    try {
      if (!tokenField.value) await fetchToken();
      // The server refuses a form sent within 3 s of its token: wait the rest of that time.
      const wait = tokenAt + 3200 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      const body = {};
      for (const el of form.elements) {
        if (!el.name) continue;
        const box = el.closest('.ayvo-field');
        if (box && getComputedStyle(box).display === 'none') continue;
        if (el.type === 'checkbox') {
          if (el.checked) body[el.name] = 'on';
        } else if (el.value.trim() || el.name === 'website') body[el.name] = el.value;
      }
      const r = await fetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const answer = await r.json().catch(() => ({}));
      if (r.status === 202) {
        window.location.assign(form.dataset.thanks);
        return;
      }
      tokenField.value = '';
      if (r.status === 400 && answer.status === 'invalid' && answer.fields) {
        let focus = null;
        for (const [name, code] of Object.entries(answer.fields)) {
          const field = form.elements.namedItem(name);
          if (field && field.id) {
            setError(field, messageFor(name, code));
            focus = focus || field;
          }
        }
        showStatus(form.dataset.errCheck);
        if (focus) focus.focus();
      } else if (r.status === 400 && answer.status === 'token') showStatus(form.dataset.errToken);
      else if (r.status === 429) showStatus(form.dataset.errRate);
      else showStatus(form.dataset.errUnavailable);
      fetchToken().catch(() => {});
    } catch {
      showStatus(form.dataset.errUnavailable);
    } finally {
      button.disabled = false;
    }
  });
})();

// Quiet motion (owner 2026-12-21): section content rises once when it comes into view. Nothing is
// hidden without this script, with reduced motion, or for content already in view.
(() => {
  if (!('IntersectionObserver' in window)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const blocks = Array.from(document.querySelectorAll('main .ayvo-section:not(#top) > .ayvo-wrap'));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.06 },
  );
  for (const b of blocks) {
    if (b.getBoundingClientRect().top < window.innerHeight) continue;
    b.classList.add('ayvo-reveal');
    io.observe(b);
  }
})();

// Technology: the hotel-portal demo's views as accessible tabs (owner 2026-12-22). Without this
// script every view stays visible one below the other.
(() => {
  for (const demo of document.querySelectorAll('[data-portal-demo]')) {
    const tabs = Array.from(demo.querySelectorAll('[role="tab"]'));
    const show = (tab, focus) => {
      for (const t of tabs) {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
      }
      if (focus) tab.focus();
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => show(tab, false));
      tab.addEventListener('keydown', (ev) => {
        const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[ev.key];
        if (next === undefined) return;
        ev.preventDefault();
        show(tabs[(next + tabs.length) % tabs.length], true);
      });
    });
    demo.classList.add('is-tabs');
    show(tabs.find((t) => t.getAttribute('aria-selected') === 'true') ?? tabs[0], false);
  }
})();

// Hospitality collections (owner 2026-12-22): the collection names choose the photo of the shared
// picture area. Without this script Premium's photo stays and all names and products remain visible.
(() => {
  const media = document.querySelector('[data-coll-media]');
  if (!media) return;
  const picks = Array.from(document.querySelectorAll('[data-pick]'));
  const show = (key) => {
    for (const item of media.querySelectorAll('[data-coll]'))
      item.classList.toggle('is-active', item.dataset.coll === key);
    for (const p of picks) p.setAttribute('aria-pressed', String(p.dataset.pick === key));
  };
  for (const p of picks) p.addEventListener('click', () => show(p.dataset.pick));
})();

// The "design proposal" notice belongs to the DEV preview only: the same files run on DEV and in
// production, so the notice is shown only on a dev.* host.
(() => {
  if (!/^dev\./.test(window.location.hostname)) return;
  for (const el of document.querySelectorAll('[data-dev-only]')) el.hidden = false;
})();
