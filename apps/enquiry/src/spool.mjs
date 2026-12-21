// The durable spool (ADR 0054): one JSON file per enquiry. An enquiry is "received" only after its
// file is written, fsynced and renamed into place (and the directory fsynced) — never before.
import { randomBytes } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';

const ID = /^ENQ-\d{8}T\d{6}Z-[0-9a-f]{8}$/;

export class Spool {
  constructor(dir) {
    this.dir = join(dir, 'items');
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }

  newId(now = new Date()) {
    const stamp = now
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d+Z$/, 'Z');
    return `ENQ-${stamp}-${randomBytes(4).toString('hex')}`;
  }

  /** Atomic, durable write (also used for every state change of an item). */
  write(item) {
    if (!ID.test(item.id)) throw new Error('bad id');
    const final = join(this.dir, `${item.id}.json`);
    const tmp = `${final}.${randomBytes(4).toString('hex')}.tmp`;
    const fd = openSync(tmp, 'wx', 0o600);
    try {
      writeSync(fd, JSON.stringify(item));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, final);
    const dirFd = openSync(this.dir, 'r');
    try {
      fsyncSync(dirFd);
    } finally {
      closeSync(dirFd);
    }
  }

  /** Every readable item; a leftover temporary file is ignored (it was never "received"). */
  list() {
    const out = [];
    for (const name of readdirSync(this.dir)) {
      if (!name.endsWith('.json')) continue;
      try {
        out.push(JSON.parse(readFileSync(join(this.dir, name), 'utf8')));
      } catch {
        // A file that cannot be read stays where it is for manual handling; it is never deleted here.
      }
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  remove(id) {
    if (!ID.test(id)) throw new Error('bad id');
    unlinkSync(join(this.dir, `${id}.json`));
  }
}
