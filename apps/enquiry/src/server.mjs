// HTTP of the enquiry intake (ADR 0054). Only Caddy reaches it (internal network); it routes exactly
//   GET  /enquiry/token  → a time-trap token (no-store)
//   POST /enquiry        → 202 JSON (fetch) or 303 to the localised result page (plain form post)
//   GET  /healthz        → internal only: Caddy never routes it
// Nothing is answered "received" before the enquiry is durably in the spool.
import { createServer } from 'node:http';
import { validate } from './validate.mjs';

const MAX_BODY = 16 * 1024;
const PREFIX = { en: '/', cs: '/cz/', nb: '/no/' };
export const resultPath = (lang, ok) =>
  `${PREFIX[lang] ?? `/${lang}/`}contact/${ok ? 'thanks' : 'error'}/`;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      // Over the limit: nothing more is kept; the rest is drained (Caddy caps the body at the edge
      // too) and the request is answered 413 once it has arrived.
      if (size <= MAX_BODY) chunks.push(c);
    });
    req.on('end', () =>
      size > MAX_BODY
        ? reject(Object.assign(new Error('too large'), { status: 413 }))
        : resolve(Buffer.concat(chunks).toString('utf8')),
    );
    req.on('error', reject);
  });
}

function parse(type, raw) {
  if (type.startsWith('application/json')) {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
    return v;
  }
  if (type.startsWith('application/x-www-form-urlencoded')) {
    const out = {};
    for (const [k, v] of new URLSearchParams(raw)) {
      if (k in out) throw new Error('repeated field');
      out[k] = v;
    }
    return out;
  }
  throw Object.assign(new Error('type'), { status: 415 });
}

export function createApp({ config, spool, tokens, limits, worker, log, now = () => Date.now() }) {
  const sameOrigin = (req) => {
    if (config.appEnv === 'test' && !config.origin) return true;
    const origin = req.headers.origin;
    if (origin) return origin === config.origin;
    const referer = req.headers.referer ?? '';
    return referer.startsWith(`${config.origin}/`);
  };
  // Caddy is the only peer; it sets X-Forwarded-For to the real client.
  const clientIp = (req) =>
    String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress)
      .split(',')[0]
      .trim();

  const reply = (res, status, body, headers = {}) => {
    res.writeHead(status, {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    });
    res.end(JSON.stringify(body));
  };

  async function post(req, res) {
    const wantsJson = String(req.headers.accept ?? '').includes('application/json');
    let lang = 'en';
    const answer = (status, body) => {
      if (status === 413) res.setHeader('Connection', 'close');
      if (wantsJson) return reply(res, status, body);
      res.writeHead(303, {
        Location: resultPath(lang, status === 202),
        'Cache-Control': 'no-store',
      });
      res.end();
    };
    if (!sameOrigin(req)) return answer(403, { status: 'forbidden' });
    let input;
    try {
      input = parse(String(req.headers['content-type'] ?? ''), await readBody(req));
    } catch (e) {
      return answer(e.status ?? 400, { status: 'invalid' });
    }
    if (typeof input.lang === 'string' && config.langs.includes(input.lang)) lang = input.lang;
    const result = validate(input);
    if (!result.ok) {
      log({ event: 'rejected', reason: 'validation', fields: Object.keys(result.errors) });
      return answer(400, { status: 'invalid', fields: result.errors });
    }
    const token = tokens.check(input.token);
    if (token !== 'ok') {
      log({ event: 'rejected', reason: `token_${token}` });
      return answer(400, { status: 'token' });
    }
    if (result.spam) {
      log({ event: 'discarded', reason: 'honeypot' });
      return answer(202, { status: 'received' });
    }
    const ip = clientIp(req);
    const limited = limits.check(ip, result.enquiry.email);
    if (limited) {
      log({ event: 'rejected', reason: `rate_${limited}` });
      return answer(429, { status: 'rate_limited' });
    }
    const at = new Date(now());
    const item = {
      id: spool.newId(at),
      createdAt: at.toISOString(),
      consentAt: at.toISOString(),
      consentVersion: config.consentVersion,
      state: 'pending',
      enquiry: result.enquiry,
      notify: { state: 'pending', attempts: 0, nextAt: 0 },
      confirm: { state: 'pending' },
    };
    try {
      spool.write(item);
    } catch {
      log({ event: 'ENQUIRY_ALERT', reason: 'spool_write_failed' });
      return answer(503, { status: 'unavailable' });
    }
    limits.record(ip, result.enquiry.email);
    log({ event: 'received', id: item.id, segment: item.enquiry.segment, lang: item.enquiry.lang });
    queueMicrotask(() =>
      worker.tick().catch(() => log({ event: 'ENQUIRY_ALERT', reason: 'worker_error' })),
    );
    return answer(202, { status: 'received', id: item.id });
  }

  return createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    try {
      if (path === '/enquiry/token' && req.method === 'GET')
        return reply(res, 200, { token: tokens.issue() });
      if (path === '/enquiry' && req.method === 'POST') return await post(req, res);
      if (path === '/healthz' && req.method === 'GET') {
        const s = worker.status();
        const degraded = s.failedRecent > 0 || s.pending > 20 || s.oldestPendingMs > 60 * 60 * 1000;
        return reply(res, 200, { status: degraded ? 'degraded' : 'ok', ...s });
      }
      if (path === '/enquiry' || path === '/enquiry/token')
        return reply(
          res,
          405,
          { status: 'method' },
          { Allow: path === '/enquiry' ? 'POST' : 'GET' },
        );
      return reply(res, 404, { status: 'not_found' });
    } catch {
      log({ event: 'ENQUIRY_ALERT', reason: 'handler_error' });
      if (!res.headersSent) reply(res, 503, { status: 'unavailable' });
    }
  });
}
