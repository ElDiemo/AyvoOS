import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Limits } from '../src/limits.mjs';
import { createApp, resultPath } from '../src/server.mjs';
import { Spool } from '../src/spool.mjs';
import { MIN_AGE_MS, Tokens } from '../src/token.mjs';
import { LANGS } from '../src/validate.mjs';

const ORIGIN = 'https://dev.ayvo.test:8443';
let now = Date.parse('2026-12-21T10:00:00Z');
const clock = () => now;
const dir = mkdtempSync(join(tmpdir(), 'enq-'));
const spool = new Spool(dir);
const ticks = [];
const worker = {
  tick: async () => ticks.push(1),
  status: () => ({ pending: 0, oldestPendingMs: 0, failed: 0, failedRecent: 0 }),
};
const config = { appEnv: 'test', origin: ORIGIN, langs: LANGS, consentVersion: 'v' };
const app = createApp({
  config,
  spool,
  tokens: new Tokens(clock),
  limits: new Limits(clock),
  worker,
  log: () => {},
  now: clock,
});
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.address().port}`;
after(() => app.close());

const form = {
  lang: 'cs',
  segment: 'workplace',
  country: 'Česko',
  organisation: 'Letiště',
  name: 'Petr',
  email: 'petr@example.com',
  privacy: 'on',
};
async function token() {
  const r = await fetch(`${base}/enquiry/token`);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const { token: t } = await r.json();
  now += MIN_AGE_MS;
  return t;
}
const post = (body, { json = true, headers = {}, ip = '1.1.1.1' } = {}) =>
  fetch(`${base}/enquiry`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      Origin: ORIGIN,
      'X-Forwarded-For': ip,
      ...(json
        ? { Accept: 'application/json', 'Content-Type': 'application/json' }
        : { 'Content-Type': 'application/x-www-form-urlencoded' }),
      ...headers,
    },
    body: json ? JSON.stringify(body) : new URLSearchParams(body).toString(),
  });

test('a valid enquiry is stored before "received" and wakes the worker', async () => {
  const r = await post({ ...form, token: await token() });
  assert.equal(r.status, 202);
  const { id } = await r.json();
  const item = spool.list().find((i) => i.id === id);
  assert.equal(item.enquiry.organisation, 'Letiště');
  assert.equal(item.state, 'pending');
  await new Promise((r2) => setImmediate(r2));
  assert.ok(ticks.length >= 1);
});

test('a plain form post is redirected to the localised result page', async () => {
  const ok = await post(
    { ...form, lang: 'nb', token: await token() },
    { json: false, ip: '2.2.2.2' },
  );
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/no/contact/thanks/');
  const bad = await post({ ...form, lang: 'cs' }, { json: false, ip: '2.2.2.2' });
  assert.equal(bad.headers.get('location'), '/cz/contact/error/');
  assert.equal(resultPath('en', true), '/contact/thanks/');
});

test('refusals: validation, too fast, replay, cross-origin, size, type, method', async () => {
  const t = await token();
  const v = await post({ ...form, email: 'x', token: t }, { ip: '3.3.3.3' });
  assert.equal(v.status, 400);
  assert.deepEqual((await v.json()).fields, { email: 'invalid' });
  const fast = await (await fetch(`${base}/enquiry/token`)).json();
  assert.equal((await post({ ...form, token: fast.token }, { ip: '3.3.3.3' })).status, 400);
  const once = await token();
  assert.equal((await post({ ...form, token: once }, { ip: '3.3.3.3' })).status, 202);
  assert.equal(
    (await (await post({ ...form, token: once }, { ip: '3.3.3.3' })).json()).status,
    'token',
  );
  assert.equal(
    (await post({ ...form, token: await token() }, { headers: { Origin: 'https://evil.test' } }))
      .status,
    403,
  );
  assert.equal(
    (await post({ ...form, message: 'x'.repeat(20_000), token: await token() })).status,
    413,
  );
  assert.equal((await post('x', { headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await fetch(`${base}/enquiry`)).status, 405);
  assert.equal((await fetch(`${base}/other`)).status, 404);
});

test('the honeypot answers "received" and stores nothing', async () => {
  const before = spool.list().length;
  const r = await post({ ...form, website: 'spam', token: await token() }, { ip: '4.4.4.4' });
  assert.equal(r.status, 202);
  assert.equal(spool.list().length, before);
});

test('rate limit per e-mail address (3 per day) answers 429', async () => {
  for (let i = 0; i < 3; i++)
    assert.equal(
      (
        await post(
          { ...form, email: 'limit@example.com', token: await token() },
          { ip: `5.5.5.${i}` },
        )
      ).status,
      202,
    );
  assert.equal(
    (await post({ ...form, email: 'limit@example.com', token: await token() }, { ip: '5.5.5.9' }))
      .status,
    429,
  );
});

test('an unwritable spool answers 503, never "received"', async () => {
  chmodSync(join(dir, 'items'), 0o500);
  try {
    const r = await post(
      { ...form, email: 'disk@example.com', token: await token() },
      { ip: '6.6.6.6' },
    );
    if (process.getuid?.() === 0) return; // root ignores the mode
    assert.equal(r.status, 503);
  } finally {
    chmodSync(join(dir, 'items'), 0o700);
  }
});
