import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Browser } from '@playwright/test';
import { json, printedBottles } from './dispatch-setup';
import { fillingStation, newCrate } from './labeling-setup';

/**
 * The redesigned bottle passport through the PUBLIC QR edge in a real browser: the real
 * deploy/prod/Caddyfile.qr (unchanged in the repository) in front of the real e2e web/API.
 * Test-only changes to the copied file, as in public-id-edge.spec.ts: Caddy's internal CA instead
 * of ACME, the upstream 127.0.0.1:<e2e web port> instead of web:3000, and loopback-only
 * listeners on high ports (host network, nothing exposed). CI, or AYVO_DOCKER_TESTS=1.
 * Screenshots through the edge go to PASSPORT_EDGE_SHOTS (default: a scratch directory).
 */
const WANT_DOCKER = !!(process.env.CI || process.env.AYVO_DOCKER_TESTS);
const QR = 'qr.e2e.test';
const PORT = 19443;
const ORIGIN = `https://${QR}:${PORT}`;
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3100);
const SHOTS = process.env.PASSPORT_EDGE_SHOTS ?? '/tmp/ayvo-passport-edge-shots';
const prodDir = resolve(import.meta.dirname, '../../../deploy/prod');
const name = `ayvo-e2e-qr-edge-${randomUUID().slice(0, 8)}`;
const docker = (args: string[]) => spawnSync('docker', args, { encoding: 'utf8' });

test.use({
  storageState: 'e2e/.auth/admin.json',
  ignoreHTTPSErrors: true, // Caddy's internal test CA; the real chain is tested in the API suite
  launchOptions: { args: [`--host-resolver-rules=MAP ${QR} 127.0.0.1`] },
});
test.skip(!WANT_DOCKER, 'needs Docker (CI or AYVO_DOCKER_TESTS=1)');
test.describe.configure({ mode: 'serial' });

function edgeFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ayvo-e2e-qr-edge-'));
  const qr = readFileSync(join(prodDir, 'Caddyfile.qr'), 'utf8');
  const globals = /^\{\n\temail \{\$ACME_EMAIL\}\n/m;
  expect(qr).toMatch(globals);
  const qrTest = qr
    .replace(
      globals,
      `{\n\temail {$ACME_EMAIL}\n\tdefault_bind 127.0.0.1\n\thttp_port 19080\n\thttps_port ${PORT}\n`,
    )
    .replace(
      /\ttls \{\n\t\tissuer acme \{\n\t\t\tdisable_http_challenge\n\t\t\}\n\t\}\n/,
      '\ttls internal\n',
    )
    .replace('reverse_proxy web:3000 {', `reverse_proxy 127.0.0.1:${WEB_PORT} {`);
  expect(qrTest).toContain(`reverse_proxy 127.0.0.1:${WEB_PORT} {`);
  expect(qrTest).toContain('\ttls internal\n');
  writeFileSync(join(dir, 'Caddyfile'), qrTest);
  return dir;
}

/** A request to the edge outside the browser: 127.0.0.1 with the QR name as SNI and Host. */
const edge = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<{
    status: number;
    headers: Record<string, string | string[] | undefined>;
    body: string;
  }>((done, fail) => {
    const req = httpsRequest(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        servername: QR,
        headers: { Host: `${QR}:${PORT}`, ...headers },
        rejectUnauthorized: false,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (body += c));
        res.on('end', () => done({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on('error', fail);
    req.end();
  });

const tokenOf = (url: string) => url.split('/').pop()!;
let bottle = '';
let crate = '';
let station = '';

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  try {
    const request = context.request;
    bottle = tokenOf((await printedBottles(request, `edge-passport-${Date.now()}`, 1)).urls[0]!);
    const crateType = await json<{ code: string }>(
      await request.post('/api/admin/catalog/crate-types', {
        data: {
          requestId: randomUUID(),
          code: `E2E-CRT-EDGE-${randomUUID().slice(0, 6).toUpperCase()}`,
          name: 'Vratná bedna (edge E2E)',
          capacity: 40,
          categoryCodes: ['HAND_SOAP'],
          reason: 'E2E typ bedny',
        },
      }),
    );
    crate = tokenOf((await newCrate(request, crateType.code)).url);
    station = tokenOf((await fillingStation(request)).url);
  } finally {
    await context.close();
  }
  mkdirSync(SHOTS, { recursive: true });
  const dir = edgeFile();
  const started = docker([
    'run',
    '-d',
    '--rm',
    '--name',
    name,
    '--network',
    'host',
    '-v',
    `${join(dir, 'Caddyfile')}:/etc/caddy/Caddyfile:ro`,
    '-e',
    `QR_DOMAIN=${QR}`,
    '-e',
    'ACME_EMAIL=ops@example.test',
    'caddy:2-alpine',
  ]);
  expect(started.status, started.stderr).toBe(0);
  await expect
    .poll(
      () =>
        edge('/icon.svg').then(
          (a) => a.status,
          () => 0,
        ),
      { timeout: 60_000 },
    )
    .toBe(200);
});

test.afterAll(() => {
  docker(['rm', '-f', name]);
});

/** An anonymous visitor (the edge drops cookies anyway) with a browser language. */
async function visitor(browser: Browser, locale: string, width: number) {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    locale,
    viewport: { width, height: 900 },
  });
  return { context, page: await context.newPage() };
}

for (const width of [390, 1440] as const) {
  for (const [lang, locale, headline] of [
    ['en', 'en-US', 'Made to come back. Again and again.'],
    ['cs', 'cs-CZ', 'Vyrobená, aby se vracela. Znovu a znovu.'],
  ] as const) {
    test(`the bottle passport through the QR edge at ${width} px, ${lang}: page, wordmark, language`, async ({
      browser,
    }) => {
      const { context, page } = await visitor(browser, locale, width);
      try {
        const responses: { url: string; status: number }[] = [];
        page.on('response', (r) => responses.push({ url: r.url(), status: r.status() }));
        const res = await page.goto(`${ORIGIN}/${bottle}`);
        expect(res?.status()).toBe(200);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(headline);
        await expect(page.getByTestId('bottle-passport')).toHaveAttribute('lang', lang);
        await expect(page.getByTestId('reuse-cycles')).toHaveText('0');
        await expect(page.getByTestId('bottle-code')).toHaveText(/^AYV-B-\d{6}$/);
        // The wordmark is loaded through the edge (/_next/static/media/…).
        const logo = page.getByRole('img', { name: 'AYVO', exact: true });
        await expect(logo).toBeVisible();
        expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
        const src = await logo.getAttribute('src');
        expect(src).toMatch(/^\/_next\/static\/media\/.+\.svg$/);
        expect(responses.find((r) => r.url === `${ORIGIN}${src}`)?.status).toBe(200);
        // So is the generic bottle illustration.
        const visual = page.getByTestId('bottle-visual');
        await expect(visual).toBeVisible();
        await expect
          .poll(() => visual.evaluate((img: HTMLImageElement) => img.naturalWidth))
          .toBeGreaterThan(0);
        expect(await visual.getAttribute('src')).toMatch(/^\/_next\/static\/media\/.+\.svg$/);
        // Everything the page loaded came from the QR host and succeeded.
        for (const r of responses) {
          expect(r.url.startsWith(`${ORIGIN}/`), r.url).toBe(true);
          expect(r.status, r.url).toBeLessThan(400);
        }
        // The client switch works behind the edge (its scripts come through /_next/static).
        const other = lang === 'en' ? 'CZ' : 'EN';
        await page.screenshot({
          path: `${SHOTS}/passport-edge-${width}-${lang}.png`,
          fullPage: true,
        });
        await page.getByTestId('language-switch').selectOption(other === 'CZ' ? 'cs' : 'en');
        await expect(page.getByTestId('bottle-passport')).toHaveAttribute(
          'lang',
          lang === 'en' ? 'cs' : 'en',
        );
        expect(page.url()).toBe(`${ORIGIN}/${bottle}`);
        expect(await context.cookies()).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }
}

test('through the edge: crate and workstation tokens as before; unknown tokens and other paths 404', async ({
  browser,
}) => {
  const { context, page } = await visitor(browser, 'cs-CZ', 390);
  try {
    expect((await page.goto(`${ORIGIN}/${crate}`))?.status()).toBe(200);
    await expect(page.getByTestId('public-crate')).toHaveText('Returnable AYVO crate');
    expect((await page.goto(`${ORIGIN}/${station}`))?.status()).toBe(200);
    await expect(page.getByTestId('public-internal')).toHaveText('Internal AYVO mark');
    // A well-formed unknown token reaches the page: its public 404, without links.
    expect((await page.goto(`${ORIGIN}/AAAAAAAAAAAAAAAAAAAAAA`))?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Not found');
    await expect(page.getByRole('link')).toHaveCount(0);
  } finally {
    await context.close();
  }
  // Anything else is the edge's own plain 404 — nothing of the application or the API.
  for (const path of [
    '/not-a-token',
    `/q/${bottle}`,
    `/${bottle}/x`,
    '/api/health',
    `/api/public/bottles/${bottle}`,
    '/login',
    '/brand/ayvo-wordmark.svg',
  ]) {
    const res = await edge(path);
    expect(res.status, path).toBe(404);
    expect(res.body, path).toBe('Not found');
  }
  expect((await edge(`/${bottle}`, {}, 'POST')).status).toBe(404);
});

test('through the edge: the query string and cookies are dropped; no cookie is set', async () => {
  const plain = await edge(`/${bottle}`, { 'Accept-Language': 'cs' });
  expect(plain.status).toBe(200);
  expect(plain.body).toContain('Vyrobená, aby se vracela. Znovu a znovu.');
  expect(plain.headers['set-cookie']).toBeUndefined();
  // A language in the query string or a cookie changes nothing: the edge passes neither.
  const tried = await edge(`/${bottle}?lang=cs&hl=cs`, {
    'Accept-Language': 'hu', // not one of the 13: English
    Cookie: 'lang=cs; ayvo_session=x',
  });
  expect(tried.status).toBe(200);
  expect(tried.body).toContain('Made to come back. Again and again.');
  expect(tried.body).not.toContain('Tahle lahev');
  expect(tried.headers['set-cookie']).toBeUndefined();
  expect(tried.headers['x-powered-by']).toBeUndefined();
  expect(tried.headers['content-security-policy']).toContain("default-src 'self'");
});
