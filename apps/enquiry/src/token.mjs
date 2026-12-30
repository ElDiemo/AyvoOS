// The time trap (ADR 0054): GET /enquiry/token issues `<issued ms>.<nonce>.<hmac>`; a post must come
// at least MIN_AGE after it and within MAX_AGE, and a token is accepted only once. The key lives in
// memory only: a restart invalidates open forms (the page asks for a new token), never a secret on disk.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const MIN_AGE_MS = 3_000;
export const MAX_AGE_MS = 2 * 60 * 60 * 1000;

export class Tokens {
  constructor(now = () => Date.now(), key = randomBytes(32)) {
    this.now = now;
    this.key = key;
    this.used = new Map(); // nonce → expiry
  }

  #mac(payload) {
    return createHmac('sha256', this.key).update(payload).digest('base64url');
  }

  issue() {
    const payload = `${this.now()}.${randomBytes(16).toString('base64url')}`;
    return `${payload}.${this.#mac(payload)}`;
  }

  /** 'ok' | 'invalid' | 'too_fast' | 'expired' | 'replayed'. A valid token is spent. */
  check(token) {
    const parts = String(token).split('.');
    if (parts.length !== 3 || !/^\d{13}$/.test(parts[0])) return 'invalid';
    const payload = `${parts[0]}.${parts[1]}`;
    const given = Buffer.from(parts[2]);
    const expected = Buffer.from(this.#mac(payload));
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'invalid';
    const age = this.now() - Number(parts[0]);
    if (age < MIN_AGE_MS) return 'too_fast';
    if (age > MAX_AGE_MS) return 'expired';
    this.#sweep();
    if (this.used.has(parts[1])) return 'replayed';
    this.used.set(parts[1], Number(parts[0]) + MAX_AGE_MS);
    return 'ok';
  }

  #sweep() {
    const now = this.now();
    for (const [nonce, expiry] of this.used) if (expiry < now) this.used.delete(nonce);
  }
}
