// A minimal SMTP client (standard library only, ADR 0054) for the approved Google Workspace relay:
// EHLO, STARTTLS with a verified certificate (TLS 1.2+), EHLO, MAIL, RCPT, DATA, QUIT. No credentials.
// One connection per message. The outcome says what is proven:
//   ACCEPTED  the relay answered 250 to the message (not "in the mailbox");
//   REJECTED  a permanent 5xx refusal; NOT_SENT  provably nothing left (no connection, 4xx, or lost
//   before the message was complete); UNCERTAIN  lost after the complete message, before the answer.
import { connect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

export const GOOGLE_RELAY = { host: 'smtp-relay.gmail.com', port: 587 };
const DEADLINE_MS = 60_000;

class Reply extends Error {
  constructor(code) {
    super(`smtp ${code}`);
    this.code = code;
  }
}

/** Reads complete SMTP replies ("250-…" lines end with "250 …"). */
function replies(socket) {
  let buf = '';
  const queue = [];
  const waiting = [];
  let failure = null;
  const push = (v) => (waiting.length ? waiting.shift()(v) : queue.push(v));
  const onData = (d) => {
    buf += d.toString('latin1');
    let m;
    while ((m = /^(\d{3}) .*\r?\n/m.exec(buf))) {
      const end = m.index + m[0].length;
      push({ code: Number(m[1]), text: buf.slice(0, end) });
      buf = buf.slice(end);
    }
  };
  const onEnd = () => {
    failure = new Error('closed');
    while (waiting.length) waiting.shift()(null);
  };
  socket.on('data', onData);
  socket.once('close', onEnd);
  socket.on('error', () => {});
  return {
    next: () =>
      new Promise((resolve, reject) => {
        if (queue.length) return resolve(queue.shift());
        if (failure) return reject(failure);
        waiting.push((v) => (v ? resolve(v) : reject(failure)));
      }),
    detach: () => {
      socket.off('data', onData);
      socket.off('close', onEnd);
    },
  };
}

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const header = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const noBreaks = (s) => String(s).replace(/[\r\n]+/g, ' ');

/** RFC 5322 message, UTF-8 text body in base64 (no dot-stuffing issues, no long lines). */
export function buildMessage({ from, to, replyTo, subject, text, messageId, date = new Date() }) {
  const body = b64(text).replace(/.{1,76}/g, '$&\r\n');
  return [
    `From: ${header(noBreaks(from.name))} <${noBreaks(from.address)}>`,
    `To: <${noBreaks(to)}>`,
    ...(replyTo ? [`Reply-To: <${noBreaks(replyTo)}>`] : []),
    `Subject: ${header(noBreaks(subject))}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${noBreaks(messageId)}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    'Auto-Submitted: auto-generated',
    '',
    body,
  ].join('\r\n');
}

/**
 * options: { host, port, ehloName, requireTls (true for the relay), tls: extra tls options (tests) }
 * mail: { from: {name,address}, to, replyTo, subject, text, messageId }
 */
export async function sendMail(options, mail, deadlineMs = DEADLINE_MS) {
  let socket;
  let complete = false; // the whole message incl. the final "." was written
  let timer;
  const run = async () => {
    socket = await new Promise((resolve, reject) => {
      const s = connect({
        host: options.host,
        port: options.port,
        family: 4,
        ...(options.localAddress ? { localAddress: options.localAddress } : {}),
      });
      s.once('connect', () => resolve(s));
      s.once('error', () => reject(Object.assign(new Error('connect'), { notConnected: true })));
      s.setTimeout(10_000, () => s.destroy());
    });
    let r = replies(socket);
    const expect = async (ok) => {
      const reply = await r.next();
      if (!ok.includes(reply.code)) throw new Reply(reply.code);
      return reply;
    };
    const cmd = async (line, ok) => {
      socket.write(`${line}\r\n`);
      return expect(ok);
    };
    await expect([220]);
    const ehlo = await cmd(`EHLO ${options.ehloName}`, [250]);
    const offersTls = /^250[ -]STARTTLS\s*$/im.test(ehlo.text);
    if (options.requireTls && !offersTls) throw new Error('no STARTTLS');
    if (offersTls) {
      await cmd('STARTTLS', [220]);
      r.detach();
      socket = await new Promise((resolve, reject) => {
        const t = tlsConnect({
          socket,
          servername: options.host,
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
          ...(options.tls ?? {}),
        });
        t.once('secureConnect', () => resolve(t));
        t.once('error', reject);
      });
      r = replies(socket);
      await cmd(`EHLO ${options.ehloName}`, [250]);
    }
    await cmd(`MAIL FROM:<${mail.from.address}>`, [250]);
    await cmd(`RCPT TO:<${mail.to}>`, [250, 251]);
    await cmd('DATA', [354]);
    socket.write(`${buildMessage(mail)}\r\n.\r\n`);
    complete = true;
    await expect([250]);
    socket.write('QUIT\r\n');
    return { kind: 'ACCEPTED' };
  };
  try {
    return await Promise.race([
      run(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('deadline')), deadlineMs);
      }),
    ]);
  } catch (e) {
    if (e instanceof Reply) {
      const family = Math.floor(e.code / 100);
      if (family === 5) return { kind: 'REJECTED', code: `RELAY_${e.code}` };
      if (family === 4) return { kind: 'NOT_SENT', code: `RELAY_${e.code}` };
    }
    if (e?.notConnected) return { kind: 'NOT_SENT', code: 'RELAY_UNREACHABLE' };
    return complete
      ? { kind: 'UNCERTAIN', code: 'CONNECTION_LOST' }
      : { kind: 'NOT_SENT', code: 'INCOMPLETE' };
  } finally {
    clearTimeout(timer);
    socket?.destroy();
  }
}

/** The transport the service uses: the relay, an explicit test server, or a simulation (no network). */
export function createTransport(env) {
  if (env.mode === 'google-relay')
    return (mail) =>
      sendMail(
        { ...GOOGLE_RELAY, ehloName: env.ehloName, requireTls: true, localAddress: '0.0.0.0' },
        mail,
      );
  if (env.mode === 'test-smtp') {
    const [host, port] = env.testSmtp.split(':');
    return (mail) =>
      sendMail(
        { host, port: Number(port), ehloName: env.ehloName, requireTls: false },
        mail,
        5_000,
      );
  }
  const sent = [];
  const simulate = async (mail) => {
    sent.push(mail);
    if (sent.length > 50) sent.shift();
    return { kind: 'ACCEPTED' };
  };
  simulate.sent = sent;
  return simulate;
}
