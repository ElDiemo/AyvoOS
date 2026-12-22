// Entry point of the enquiry intake (ADR 0054). Structured logs to stdout, never personal data:
// item id, segment, language, outcome.
import { loadConfig } from './config.mjs';
import { Limits } from './limits.mjs';
import { createApp } from './server.mjs';
import { createTransport } from './smtp.mjs';
import { Spool } from './spool.mjs';
import { Tokens } from './token.mjs';
import { Worker } from './worker.mjs';

const config = loadConfig();
const log = (entry) =>
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
const spool = new Spool(config.spoolDir);
const limits = new Limits();
limits.seed(spool.list());
const worker = new Worker({ spool, send: createTransport(config), config, log });
const app = createApp({ config, spool, tokens: new Tokens(), limits, worker, log });

app.listen(config.port, '0.0.0.0', () =>
  log({ event: 'started', mode: config.mode, env: config.appEnv }),
);
const timer = setInterval(
  () => worker.tick().catch(() => log({ event: 'ENQUIRY_ALERT', reason: 'worker_error' })),
  config.workerIntervalMs,
);

const stop = () => {
  clearInterval(timer);
  app.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5_000).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
