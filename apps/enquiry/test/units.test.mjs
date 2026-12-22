import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Limits } from '../src/limits.mjs';
import { confirmation, notification } from '../src/messages.mjs';
import { Spool } from '../src/spool.mjs';
import { MAX_AGE_MS, MIN_AGE_MS, Tokens } from '../src/token.mjs';
import { clean, validate } from '../src/validate.mjs';

const good = {
  lang: 'cs',
  segment: 'hospitality',
  country: 'Česko',
  organisation: 'Hotel Test',
  name: 'Jana Testová',
  email: 'jana@example.com',
  rooms: '120',
  privacy: 'on',
  token: 't',
};

test('a complete enquiry is accepted and cleaned', () => {
  const r = validate({ ...good, message: '  Dobrý den\r\nřádek 2\u0007 ' });
  assert.equal(r.ok, true);
  assert.equal(r.enquiry.message, 'Dobrý den\nřádek 2');
  assert.equal(r.enquiry.rooms, 120);
  assert.equal(r.spam, false);
});

test('required fields, unknown fields, consent, e-mail and numbers are checked', () => {
  assert.deepEqual(validate({ ...good, extra: 'x' }).errors, { extra: 'unknown' });
  const r = validate({ lang: 'xx', segment: 'public', token: '' });
  assert.equal(r.ok, false);
  for (const f of [
    'lang',
    'segment',
    'country',
    'organisation',
    'name',
    'email',
    'privacy',
    'token',
  ])
    assert.ok(r.errors[f], f);
  assert.equal(validate({ ...good, email: 'no-at-sign' }).errors.email, 'invalid');
  assert.equal(validate({ ...good, sites: '-3' }).errors.sites, 'invalid');
  assert.equal(validate({ ...good, message: 'x'.repeat(3001) }).errors.message, 'too_long');
  assert.equal(
    validate({ ...good, segment: 'care', rooms: '50' }).enquiry.rooms,
    undefined,
    'rooms only for hotels',
  );
});

test('the honeypot marks spam; header line breaks never survive in one-line fields', () => {
  assert.equal(validate({ ...good, website: 'http://spam' }).spam, true);
  assert.equal(clean('a\r\nBcc: x@y'), 'a  Bcc: x@y');
});

test('tokens: too fast, valid once, replay, expiry, forgery', () => {
  let now = 1_800_000_000_000;
  const tokens = new Tokens(() => now);
  const t = tokens.issue();
  assert.equal(tokens.check(t), 'too_fast');
  now += MIN_AGE_MS;
  assert.equal(tokens.check(t), 'ok');
  assert.equal(tokens.check(t), 'replayed');
  const old = tokens.issue();
  now += MAX_AGE_MS + 1;
  assert.equal(tokens.check(old), 'expired');
  assert.equal(tokens.check(`${t.slice(0, -2)}xx`), 'invalid');
  assert.equal(
    new Tokens(() => now).check(tokens.issue()),
    'invalid',
    'another key (a restart) invalidates',
  );
});

test('rate limits per address, per e-mail and globally', () => {
  let now = 1_800_000_000_000;
  const limits = new Limits(() => now);
  for (let i = 0; i < 5; i++) {
    assert.equal(limits.check('1.2.3.4', `a${i}@x.cz`), null);
    limits.record('1.2.3.4', `a${i}@x.cz`);
  }
  assert.equal(limits.check('1.2.3.4', 'new@x.cz'), 'ip');
  now += 11 * 60_000;
  assert.equal(limits.check('1.2.3.4', 'new@x.cz'), null);
  for (let i = 0; i < 3; i++) limits.record(`9.9.9.${i}`, 'Same@x.cz');
  assert.equal(limits.check('8.8.8.8', 'same@X.cz'.toLowerCase()), 'email');
  const fresh = new Limits(() => now);
  fresh.seed(
    Array.from({ length: 200 }, (_, i) => ({
      createdAt: new Date(now - 1000).toISOString(),
      enquiry: { email: `p${i}@x.cz` },
    })),
  );
  assert.equal(fresh.check('5.5.5.5', 'other@x.cz'), 'global', 'the spool counts after a restart');
});

test('the spool writes atomically and ignores temporary leftovers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'enq-'));
  const spool = new Spool(dir);
  const id = spool.newId(new Date('2026-12-21T10:00:00Z'));
  assert.match(id, /^ENQ-20261221T100000Z-[0-9a-f]{8}$/);
  spool.write({ id, createdAt: '2026-12-21T10:00:00.000Z', state: 'pending' });
  writeFileSync(join(dir, 'items', `${id}.json.dead.tmp`), '{broken');
  assert.deepEqual(
    spool.list().map((i) => i.id),
    [id],
  );
  assert.deepEqual(
    readdirSync(join(dir, 'items')).filter((f) => f.endsWith('.json')),
    [`${id}.json`],
  );
  assert.throws(() => spool.write({ id: '../evil' }));
});

test('messages: the notification has every field, the confirmation never the message', () => {
  const item = {
    id: 'ENQ-20261221T100000Z-0000abcd',
    createdAt: '2026-12-21T10:00:00.000Z',
    consentAt: '2026-12-21T10:00:00.000Z',
    consentVersion: 'v',
    enquiry: { ...validate({ ...good, message: 'SECRET TEXT' }).enquiry },
  };
  const n = notification(item, { devPrefix: '[DEV] ' });
  assert.match(n.subject, /^\[DEV\] Poptávka z webu – AYVO Hospitality – Hotel Test/);
  assert.match(n.text, /SECRET TEXT/);
  assert.match(n.text, /Počet pokojů: 120/);
  const c = confirmation(item, { devPrefix: '' });
  assert.equal(c.subject, 'Vaše poptávka u AYVO');
  assert.doesNotMatch(c.text, /SECRET TEXT/);
  // A useful confirmation (owner 2026-12-22): the structured fields, what happens next, the
  // company and the privacy link — never the message or the phone.
  assert.match(c.text, /Organizace: Hotel Test/);
  assert.match(c.text, /Co bude dál:/);
  assert.match(c.text, /https:\/\/ayvo\.co\/cz\/privacy\//);
  assert.match(c.text, /IČO 23261781/);
  assert.doesNotMatch(c.text, /Telefon/);
  assert.match(n.text, /přijato \d{1,2}\. \d{1,2}\. 2026 \d{1,2}:\d{2} \(Praha\)/);
});
