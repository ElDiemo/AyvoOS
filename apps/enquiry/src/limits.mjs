// Rate limits (ADR 0054). Per client IP: 5 per 10 minutes and 20 per day — kept in memory under a
// salted hash (the salt rotates daily and is never stored, so the address cannot be recovered).
// Per e-mail address: 3 per day, and globally 200 per hour — counted from the spool, so they survive
// a restart. Only accepted (stored) enquiries count.
import { createHash, randomBytes } from 'node:crypto';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
export const LIMITS = {
  ipShort: [5, 10 * MIN],
  ipDay: [20, DAY],
  emailDay: [3, DAY],
  globalHour: [200, HOUR],
};

export class Limits {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.ip = new Map(); // hash → [times]
    this.accepted = []; // { at, email } from the spool and new enquiries
    this.saltDay = -1;
  }

  #hash(ip) {
    const day = Math.floor(this.now() / DAY);
    if (day !== this.saltDay) {
      this.salt = randomBytes(16);
      this.saltDay = day;
      this.ip.clear();
    }
    return createHash('sha256').update(this.salt).update(String(ip)).digest('base64url');
  }

  /** Load the spool's recent items (after a restart). */
  seed(items) {
    for (const it of items)
      this.accepted.push({ at: Date.parse(it.createdAt), email: it.enquiry.email.toLowerCase() });
  }

  /** null when allowed, else the limit that applies. Call before storing; record() after. */
  check(ip, email) {
    const now = this.now();
    this.accepted = this.accepted.filter((a) => now - a.at < DAY);
    const times = (this.ip.get(this.#hash(ip)) ?? []).filter((t) => now - t < DAY);
    if (times.filter((t) => now - t < LIMITS.ipShort[1]).length >= LIMITS.ipShort[0]) return 'ip';
    if (times.length >= LIMITS.ipDay[0]) return 'ip';
    const mail = email.toLowerCase();
    if (this.accepted.filter((a) => a.email === mail).length >= LIMITS.emailDay[0]) return 'email';
    if (this.accepted.filter((a) => now - a.at < HOUR).length >= LIMITS.globalHour[0])
      return 'global';
    return null;
  }

  record(ip, email) {
    const now = this.now();
    const key = this.#hash(ip);
    this.ip.set(key, [...(this.ip.get(key) ?? []).filter((t) => now - t < DAY), now]);
    this.accepted.push({ at: now, email: email.toLowerCase() });
  }
}
