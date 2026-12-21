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
  const menus = Array.from(document.querySelectorAll('details[data-navmenu], details[data-langmenu]'));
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

  // The enquiry form: the area from the link (?area=…), rooms for hotels, otherwise the size of
  // the operation; checked in the browser, then the e-mail app opens with the enquiry prepared
  // (design proposal: no server delivery yet — never a pretended success).
  const form = document.querySelector('form[data-enquiry]');
  if (!form) return;
  const area = form.querySelector('#f-segment');
  const fromLink = new URLSearchParams(window.location.search).get('area');
  if (fromLink && area.querySelector(`option[value="${CSS.escape(fromLink)}"]`)) area.value = fromLink;
  const sync = () => form.setAttribute('data-area', area.value || '');
  area.addEventListener('change', sync);
  sync();

  const status = form.querySelector('[data-form-status]');
  const setError = (field, message) => {
    const box = form.querySelector(`[data-field="${field.id}"]`);
    const err = form.querySelector(`#${field.id}-err`);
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
  form.addEventListener('submit', (ev) => {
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
      status.textContent = form.dataset.errRequired;
      status.hidden = false;
      first.focus();
      return;
    }
    status.hidden = true;
    const lines = [];
    for (const el of form.querySelectorAll('input:not([type=checkbox]), select, textarea')) {
      const box = el.closest('.ayvo-field');
      if (!el.value.trim() || (box && getComputedStyle(box).display === 'none')) continue;
      const label = form.querySelector(`label[for="${el.id}"]`).textContent.replace('*', '').trim();
      const value = el.tagName === 'SELECT' ? el.options[el.selectedIndex].text : el.value.trim();
      lines.push(`${label}: ${value}`);
    }
    const subject = `${form.dataset.subject} – ${area.options[area.selectedIndex].text}`;
    window.location.href = `mailto:${form.dataset.mail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
  });
})();
