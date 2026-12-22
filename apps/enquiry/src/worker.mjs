// Delivery (ADR 0054): for every stored enquiry, the notification to AYVO and then one confirmation
// to the sender. The notification is retried with backoff for 24 h — an uncertain attempt too, since a
// duplicate in the AYVO mailbox is harmless and a lost enquiry is not — then marked failed and alerted.
// The confirmation is sent at most once per address per 24 h and never retried after an uncertain
// attempt (a person must not receive several). Items are deleted 30 days after they are finished.
import { confirmation, notification } from './messages.mjs';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
export const BACKOFF_MS = [1, 5, 15, 30, 60, 120, 240, 360].map((m) => m * MIN);
export const GIVE_UP_MS = DAY;
export const RETENTION_MS = 30 * DAY;

export class Worker {
  constructor({ spool, send, config, log, now = () => Date.now() }) {
    Object.assign(this, { spool, send, config, log, now });
    this.running = false;
  }

  #mail(item, kind) {
    const prefix = this.config.devPrefix;
    const content =
      kind === 'notify'
        ? notification(item, { devPrefix: prefix })
        : confirmation(item, { devPrefix: prefix });
    return {
      from: { name: 'AYVO', address: this.config.mailFrom },
      to: kind === 'notify' ? this.config.mailTo : item.enquiry.email,
      replyTo: kind === 'notify' ? item.enquiry.email : this.config.mailTo,
      messageId: `${item.id}.${kind}@${this.config.messageIdDomain}`,
      ...content,
    };
  }

  /** One pass over the spool. Never runs twice at the same time. */
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const items = this.spool.list();
      for (const item of items) await this.#handle(item, items);
    } finally {
      this.running = false;
    }
  }

  async #handle(item, all) {
    const now = this.now();
    if (item.state !== 'pending') {
      if (now - Date.parse(item.finishedAt) > RETENTION_MS) {
        this.spool.remove(item.id);
        this.log({ event: 'enquiry_removed', id: item.id });
      }
      return;
    }
    const n = item.notify;
    if (n.state === 'pending' && now >= n.nextAt) {
      const outcome = await this.send(this.#mail(item, 'notify'));
      n.attempts += 1;
      n.last = outcome.kind === 'ACCEPTED' ? 'ACCEPTED' : `${outcome.kind}:${outcome.code}`;
      if (outcome.kind === 'ACCEPTED') n.state = 'sent';
      else if (outcome.kind === 'REJECTED' || now - Date.parse(item.createdAt) >= GIVE_UP_MS)
        n.state = 'failed';
      else n.nextAt = now + BACKOFF_MS[Math.min(n.attempts - 1, BACKOFF_MS.length - 1)];
      this.spool.write(item);
      this.log({ event: 'notify', id: item.id, attempt: n.attempts, outcome: n.last });
      if (n.state === 'failed')
        this.log({ event: 'ENQUIRY_ALERT', id: item.id, reason: 'notification_failed' });
    }
    if (n.state === 'pending') return;

    const c = item.confirm;
    if (c.state === 'pending') {
      const email = item.enquiry.email.toLowerCase();
      const recent = all.some(
        (o) =>
          o.id !== item.id &&
          o.confirm?.sentAt &&
          o.enquiry.email.toLowerCase() === email &&
          now - Date.parse(o.confirm.sentAt) < DAY,
      );
      if (recent || !this.config.confirmations) c.state = 'skipped';
      else {
        const outcome = await this.send(this.#mail(item, 'confirm'));
        c.last = outcome.kind === 'ACCEPTED' ? 'ACCEPTED' : `${outcome.kind}:${outcome.code}`;
        c.state = outcome.kind === 'ACCEPTED' ? 'sent' : 'not_sent';
        if (outcome.kind === 'ACCEPTED') c.sentAt = new Date(now).toISOString();
      }
      this.log({ event: 'confirm', id: item.id, outcome: c.last ?? c.state });
    }
    item.state = n.state === 'sent' ? 'delivered' : 'failed';
    item.finishedAt = new Date(now).toISOString();
    this.spool.write(item);
  }

  /** For /healthz and the alert: waiting items, the oldest waiting age, failed items. */
  status() {
    const items = this.spool.list();
    const pending = items.filter((i) => i.state === 'pending');
    const oldest = pending.length ? this.now() - Date.parse(pending[0].createdAt) : 0;
    const failed = items.filter((i) => i.state === 'failed');
    return {
      pending: pending.length,
      oldestPendingMs: oldest,
      failed: failed.length,
      // Failures of the last 24 h: what the PROD check alerts on (a failed item stays in the spool
      // for 30 days, so the total alone would keep the alarm on for a month).
      failedRecent: failed.filter((i) => this.now() - Date.parse(i.finishedAt) < DAY).length,
    };
  }
}
