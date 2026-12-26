// The one schema of a website enquiry (ADR 0054). The server is authoritative; the page only mirrors
// the required fields for convenience. Unknown fields are refused, text is cleaned, nothing is HTML.

export const LANGS = ['en', 'cs', 'de', 'fr', 'es', 'it', 'pl', 'nl', 'sv', 'da', 'nb', 'pt', 'fi'];
export const SEGMENTS = [
  'hospitality',
  'care',
  'workplace',
  'active',
  'education',
  'health',
  'groups',
  'other',
];

/** Field → [required, max length]. `rooms` only for hospitality, `sites`/`rooms` whole numbers. */
const TEXT = {
  country: [true, 100],
  organisation: [true, 200],
  name: [true, 200],
  email: [true, 254],
  phone: [false, 50],
  size: [false, 200],
  message: [false, 3000],
};
const NUMBERS = ['sites', 'rooms'];
const CONTROL = ['lang', 'segment', 'privacy', 'token', 'website'];
export const FIELDS = new Set([...Object.keys(TEXT), ...NUMBERS, ...CONTROL]);

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

/** Control characters out (a message keeps its line breaks), whitespace trimmed. */
export function clean(value, multiline = false) {
  const s = String(value ?? '').normalize('NFC');
  const stripped = multiline
    ? s
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, '')
    : s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ');
  return stripped.trim();
}

/**
 * Returns { ok: true, enquiry, spam } or { ok: false, errors: { field: code } }.
 * `spam` = the honeypot was filled: the caller answers as if accepted and stores nothing.
 */
export function validate(input) {
  const errors = {};
  for (const key of Object.keys(input)) if (!FIELDS.has(key)) errors[key] = 'unknown';
  if (Object.keys(errors).length) return { ok: false, errors };

  const spam = clean(input.website) !== '';
  const lang = LANGS.includes(input.lang) ? input.lang : null;
  if (!lang) errors.lang = 'invalid';
  const segment = SEGMENTS.includes(input.segment) ? input.segment : null;
  if (!segment) errors.segment = input.segment ? 'invalid' : 'required';

  const out = { lang, segment };
  for (const [key, [required, max]] of Object.entries(TEXT)) {
    const v = clean(input[key], key === 'message');
    if (!v) {
      if (required) errors[key] = 'required';
      continue;
    }
    if (v.length > max) errors[key] = 'too_long';
    out[key] = v;
  }
  if (out.email && !EMAIL.test(out.email)) errors.email = 'invalid';
  for (const key of NUMBERS) {
    const v = clean(input[key]);
    if (!v) continue;
    if (key === 'rooms' && segment !== 'hospitality') continue; // the page hides it; never stored
    if (!/^\d{1,6}$/.test(v) || Number(v) < 1) errors[key] = 'invalid';
    else out[key] = Number(v);
  }
  const privacy = input.privacy;
  if (!(privacy === true || privacy === 'on' || privacy === 'true')) errors.privacy = 'required';
  if (typeof input.token !== 'string' || !input.token) errors.token = 'required';

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, enquiry: out, spam };
}
