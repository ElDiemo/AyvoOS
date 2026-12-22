// Environment of the enquiry intake (ADR 0054). Fails at start on anything missing or unsafe.
import { LANGS } from './validate.mjs';

const EMAIL = /^[^\s@<>]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

export function loadConfig(env = process.env) {
  const fail = (key, why) => {
    throw new Error(`invalid configuration: ${key} ${why}`);
  };
  const appEnv = env.ENQUIRY_ENV;
  if (!['development', 'test', 'production'].includes(appEnv))
    fail('ENQUIRY_ENV', 'must be development, test or production');
  const mode = env.ENQUIRY_MAIL;
  if (!['google-relay', 'simulation', 'test-smtp'].includes(mode))
    fail('ENQUIRY_MAIL', 'must be google-relay, simulation or test-smtp');
  if (mode === 'test-smtp' && appEnv !== 'test')
    fail('ENQUIRY_MAIL', 'test-smtp only with ENQUIRY_ENV=test');
  if (mode === 'simulation' && appEnv === 'production')
    fail('ENQUIRY_MAIL', 'simulation never in production');
  const origin = env.ENQUIRY_ORIGIN ?? '';
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(origin) && appEnv !== 'test')
    fail('ENQUIRY_ORIGIN', 'must be the https origin of the site');
  for (const key of ['ENQUIRY_MAIL_TO', 'ENQUIRY_MAIL_FROM'])
    if (!EMAIL.test(env[key] ?? '')) fail(key, 'must be an e-mail address');
  if (mode === 'google-relay' && !/^[a-z0-9.-]+$/.test(env.ENQUIRY_EHLO_NAME ?? ''))
    fail('ENQUIRY_EHLO_NAME', 'is the host name the relay greets');
  if (mode === 'test-smtp' && !/^[\w.-]+:\d+$/.test(env.ENQUIRY_TEST_SMTP ?? ''))
    fail('ENQUIRY_TEST_SMTP', 'is host:port');
  return {
    appEnv,
    mode,
    origin,
    port: Number(env.ENQUIRY_PORT ?? 8081),
    spoolDir: env.ENQUIRY_SPOOL_DIR ?? '/spool',
    mailTo: env.ENQUIRY_MAIL_TO,
    mailFrom: env.ENQUIRY_MAIL_FROM,
    ehloName: env.ENQUIRY_EHLO_NAME ?? 'localhost',
    testSmtp: env.ENQUIRY_TEST_SMTP,
    messageIdDomain: env.ENQUIRY_MAIL_FROM.split('@')[1],
    // Every message from a non-production environment says so in its subject.
    devPrefix: appEnv === 'production' ? '' : '[DEV] ',
    confirmations: env.ENQUIRY_CONFIRMATIONS !== 'off',
    // The version of the form's privacy acknowledgement text (owner 2026-12-22: acknowledgement, not consent).
    consentVersion: env.ENQUIRY_CONSENT_VERSION ?? 'web-2026-12-22-notice',
    workerIntervalMs: Number(env.ENQUIRY_WORKER_INTERVAL_MS ?? 15_000),
    langs: LANGS,
  };
}
