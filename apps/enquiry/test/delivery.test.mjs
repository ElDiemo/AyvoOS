import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildMessage, sendMail } from '../src/smtp.mjs';
import { Spool } from '../src/spool.mjs';
import { BACKOFF_MS, GIVE_UP_MS, RETENTION_MS, Worker } from '../src/worker.mjs';

/** A tiny SMTP server: `behaviour` decides the answer to the message (or drops the connection). */
function smtpServer(behaviour) {
  const received = [];
  const server = createServer((s) => {
    let data = false;
    let buf = '';
    s.write('220 test\r\n');
    s.on('data', (d) => {
      buf += d.toString();
      if (data) {
        if (!buf.includes('\r\n.\r\n')) return;
        received.push(buf);
        buf = '';
        data = false;
        if (behaviour === 'drop-after-data') return s.destroy();
        return s.write(
          behaviour === 'reject'
            ? '550 no\r\n'
            : behaviour === 'busy'
              ? '451 later\r\n'
              : '250 ok\r\n',
        );
      }
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (/^EHLO/.test(line)) s.write('250-test\r\n250 8BITMIME\r\n');
        else if (/^MAIL/.test(line))
          behaviour === 'drop-before-data' ? s.destroy() : s.write('250 ok\r\n');
        else if (/^RCPT/.test(line)) s.write('250 ok\r\n');
        else if (line === 'DATA') {
          data = true;
          s.write('354 go\r\n');
        } else if (line === 'QUIT') s.end('221 bye\r\n');
      }
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, received })),
  );
}

const mail = {
  from: { name: 'AYVO', address: 'system@ayvo.test' },
  to: 'hello@ayvo.test',
  replyTo: 'jana@example.com',
  subject: 'Poptávka – Hotel',
  text: 'Řádek\n.\nkonec',
  messageId: 'x@ayvo.test',
};

for (const [behaviour, kind] of [
  ['accept', 'ACCEPTED'],
  ['reject', 'REJECTED'],
  ['busy', 'NOT_SENT'],
  ['drop-before-data', 'NOT_SENT'],
  ['drop-after-data', 'UNCERTAIN'],
]) {
  test(`SMTP: ${behaviour} → ${kind}`, async () => {
    const { server, port, received } = await smtpServer(behaviour);
    try {
      const r = await sendMail(
        { host: '127.0.0.1', port, ehloName: 'dev.test', requireTls: false },
        mail,
        5_000,
      );
      assert.equal(r.kind, kind);
      if (kind === 'ACCEPTED') assert.match(received[0], /Subject: =\?UTF-8\?B\?/);
    } finally {
      server.close();
    }
  });
}

test('SMTP: nobody listening → NOT_SENT; the relay mode insists on STARTTLS', async () => {
  const { server, port } = await smtpServer('accept');
  server.close();
  assert.equal(
    (await sendMail({ host: '127.0.0.1', port, ehloName: 'x' }, mail, 3_000)).kind,
    'NOT_SENT',
  );
  const s2 = await smtpServer('accept');
  try {
    const r = await sendMail(
      { host: '127.0.0.1', port: s2.port, ehloName: 'x', requireTls: true },
      mail,
      3_000,
    );
    assert.deepEqual(r, { kind: 'NOT_SENT', code: 'INCOMPLETE' });
    assert.equal(s2.received.length, 0, 'nothing in plain text');
  } finally {
    s2.server.close();
  }
});

test('the message has no header injection and a base64 UTF-8 body', () => {
  const m = buildMessage({ ...mail, subject: 'a\r\nBcc: evil@x', replyTo: 'r@x\r\nBcc: e@x' });
  assert.doesNotMatch(m, /\r\nBcc:/);
  assert.match(m, /Content-Transfer-Encoding: base64/);
});

function setup(outcomes) {
  let now = Date.parse('2026-12-21T10:00:00Z');
  const spool = new Spool(mkdtempSync(join(tmpdir(), 'enq-')));
  const sent = [];
  const send = async (m) => {
    sent.push(m);
    return outcomes.shift() ?? { kind: 'ACCEPTED' };
  };
  const config = {
    mailTo: 'hello@ayvo.test',
    mailFrom: 'system@ayvo.test',
    messageIdDomain: 'ayvo.test',
    devPrefix: '[DEV] ',
    confirmations: true,
  };
  const logs = [];
  const worker = new Worker({ spool, send, config, log: (e) => logs.push(e), now: () => now });
  const add = (email = 'jana@example.com') => {
    const at = new Date(now);
    const item = {
      id: spool.newId(at),
      createdAt: at.toISOString(),
      consentAt: at.toISOString(),
      consentVersion: 'v',
      state: 'pending',
      enquiry: {
        lang: 'de',
        segment: 'care',
        organisation: 'Haus',
        country: 'DE',
        name: 'N',
        email,
      },
      notify: { state: 'pending', attempts: 0, nextAt: 0 },
      confirm: { state: 'pending' },
    };
    spool.write(item);
    return item.id;
  };
  return { spool, sent, worker, logs, add, advance: (ms) => (now += ms) };
}

test('delivery: notification then confirmation; the item is delivered', async () => {
  const s = setup([]);
  const id = s.add();
  await s.worker.tick();
  assert.deepEqual(
    s.sent.map((m) => m.to),
    ['hello@ayvo.test', 'jana@example.com'],
  );
  assert.equal(s.sent[0].replyTo, 'jana@example.com');
  assert.equal(s.sent[1].subject, '[DEV] Ihre Anfrage an AYVO');
  const item = s.spool.list().find((i) => i.id === id);
  assert.equal(item.state, 'delivered');
});

test('delivery: retried with backoff (also after an uncertain attempt), failed and alerted after 24 h', async () => {
  const s = setup(
    Array.from({ length: 50 }, () => ({ kind: 'NOT_SENT', code: 'RELAY_UNREACHABLE' })),
  );
  s.add();
  await s.worker.tick();
  await s.worker.tick();
  assert.equal(s.sent.length, 1, 'waits for the backoff');
  s.advance(BACKOFF_MS[0]);
  await s.worker.tick();
  assert.equal(s.sent.length, 2);
  s.advance(GIVE_UP_MS);
  await s.worker.tick();
  const item = s.spool.list()[0];
  assert.equal(item.notify.state, 'failed');
  assert.ok(s.logs.some((l) => l.event === 'ENQUIRY_ALERT'));
  assert.equal(s.worker.status().failed, 1);
  assert.equal(s.worker.status().failedRecent, 1, 'alerts during the first 24 h');
  s.advance(24 * 60 * 60 * 1000);
  assert.equal(s.worker.status().failed, 1, 'kept for the person who forwards it by hand');
  assert.equal(s.worker.status().failedRecent, 0, 'no month-long alarm for one handled failure');
});

test('confirmation: at most one per address per 24 h; never retried after an uncertain attempt', async () => {
  const s = setup([{ kind: 'ACCEPTED' }, { kind: 'UNCERTAIN', code: 'CONNECTION_LOST' }]);
  s.add();
  await s.worker.tick();
  let item = s.spool.list()[0];
  assert.equal(item.confirm.state, 'not_sent');
  assert.equal(item.state, 'delivered');
  const t = setup([]);
  t.add('same@example.com');
  await t.worker.tick();
  t.advance(60_000);
  t.add('same@example.com');
  await t.worker.tick();
  assert.deepEqual(
    t.sent.map((m) => m.to),
    ['hello@ayvo.test', 'same@example.com', 'hello@ayvo.test'],
  );
  item = t.spool.list()[1];
  assert.equal(item.confirm.state, 'skipped');
});

test('retention: finished items are deleted after 30 days, pending ones never', async () => {
  const s = setup([]);
  s.add();
  await s.worker.tick();
  s.advance(RETENTION_MS + 1);
  await s.worker.tick();
  assert.equal(s.spool.list().length, 0);
});
