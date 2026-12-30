import { mkdirSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { json, noOverflow, printedBottles } from './dispatch-setup';
import { e2eRows } from './e2e-db';

/**
 * The public bottle passport (`/q/<token>`; publicly `https://<QR host>/<token>`) without any
 * sign-in: English by default, Czech for a browser that prefers Czech (Accept-Language — the QR
 * edge passes no query string or cookie), any other language in English, an in-page switch, the
 * real count of the public DTO, read-only on every GET. Screenshots at 320 / 390 / 1440 px go to
 * PASSPORT_SHOTS (default: a scratch directory outside the repository).
 */
test.describe.configure({ mode: 'serial' });

const SHOTS = process.env.PASSPORT_SHOTS ?? '/tmp/ayvo-passport-shots';
let urls: string[] = [];

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  try {
    urls = (await printedBottles(context.request, `passport-${Date.now()}`, 2)).urls;
  } finally {
    await context.close();
  }
  mkdirSync(SHOTS, { recursive: true });
});

/**
 * A visitor without a session, with the given browser language (the browser's locale and the exact
 * Accept-Language header it sends); none = the browser's default (en-US).
 */
async function visitor(browser: Browser, acceptLanguage?: string, width = 390) {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width, height: 900 },
    ...(acceptLanguage
      ? {
          locale: acceptLanguage.split(/[,;]/)[0],
          extraHTTPHeaders: { 'Accept-Language': acceptLanguage },
        }
      : {}),
  });
  const page = await context.newPage();
  return { context, page };
}

/** The resources the page loads: only its own origin (no fonts, trackers or remote images). */
function watchRequests(page: Page) {
  const seen: string[] = [];
  page.on('request', (r) => seen.push(r.url()));
  return seen;
}

const EN = {
  headline: 'Made to come back. Again and again.',
  cycles: 'Completed reuse cycles',
  unavailable: 'Not available yet',
  invite: 'You’re part of this bottle’s reuse journey.',
  co2: 'To be measured in the pilot',
  method: 'How we calculate impact',
};
const CS = {
  headline: 'Vyrobená, aby se vracela. Znovu a znovu.',
  cycles: 'Dokončené cykly použití',
  unavailable: 'Zatím nedostupné',
  invite: 'I váš pobyt je součástí příběhu téhle lahve.',
  co2: 'Změříme v pilotu',
  method: 'Jak počítáme dopad',
};

async function expectLanguage(page: Page, texts: typeof EN, lang: 'en' | 'cs') {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.headline);
  await expect(page.getByTestId('bottle-passport')).toHaveAttribute('lang', lang);
  await expect(page.getByText(texts.cycles)).toBeVisible();
  // Status, hotel and CO2e are not in the public contract: "not available yet", never guessed.
  await expect(page.getByTestId('passport-invite').locator('p').first()).toHaveText(texts.invite);
  for (const id of ['fact-status', 'fact-place'])
    await expect(page.getByTestId(id).locator('dd')).toHaveText(texts.unavailable);
  // CO2e: no figure — "to be quantified", with the method closed until opened.
  await expect(page.getByTestId('fact-co2e').locator('dd span').first()).toHaveText(texts.co2);
  await expect(page.getByTestId('impact-method').locator('summary')).toHaveText(texts.method);
}

for (const width of [320, 390, 1440] as const) {
  for (const [lang, header, texts] of [
    ['en', 'en-GB,en;q=0.9', EN],
    ['cs', 'cs-CZ,cs;q=0.9,en;q=0.8', CS],
  ] as const) {
    test(`at ${width} px in ${lang}: the real code and count, nothing else, no overflow`, async ({
      browser,
      request,
    }) => {
      const { context, page } = await visitor(browser, header, width);
      try {
        const seen = watchRequests(page);
        const token = urls[0]!.split('/').pop()!;
        const dto = await json<{ bottleCode: string; reuseCycles: number }>(
          await request.get(`/api/public/bottles/${token}`),
        );
        const res = await page.goto(urls[0]!);
        expect(res?.status()).toBe(200);
        await expectLanguage(page, texts, lang);
        await expect(page.getByTestId('bottle-code')).toHaveText(dto.bottleCode);
        await expect(page.getByTestId('reuse-cycles')).toHaveText(String(dto.reuseCycles));
        await expect(page.getByRole('img', { name: 'AYVO', exact: true })).toBeVisible();
        // Links: only the two method sources, inside the closed "How we calculate impact".
        await expect(page.locator('a')).toHaveCount(2);
        await expect(page.getByRole('link')).toHaveCount(0); // closed: not visible yet
        await expect(page.locator('body')).not.toContainText(
          /Illustrative|demo|fictitious|qr\.ayvo\.co|mydlo1|BC-\d/i,
        );
        // Small gold text in the darker, AA-compliant gold (#7d5f30), not the marketing #b08d57.
        await expect(page.getByTestId('passport-kicker')).toHaveCSS('color', 'rgb(125, 95, 48)');
        // The approved design (= https://ayvo.co/demo/): the whole passport in a thin gold line
        // on cream, the gold band, bold values on the card.
        await expect(page.getByTestId('bottle-passport')).toHaveCSS(
          'border-top-color',
          'rgb(220, 203, 176)',
        );
        await expect(page.getByTestId('bottle-passport')).toHaveCSS(
          'background-color',
          'rgb(252, 249, 244)',
        );
        await expect(page.getByTestId('passport-band')).toHaveCSS(
          'background-color',
          'rgb(205, 182, 142)',
        );
        await expect(page.getByTestId('fact-status').locator('dd')).toHaveCSS(
          'color',
          'rgb(17, 17, 17)',
        );
        // The photo panel and the method link are never cut off.
        const box = (await page.getByTestId('bottle-visual').boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        await expect(page.getByTestId('impact-method').locator('summary')).toBeVisible();
        await expect(page.getByTestId('bottle-visual')).toBeVisible();
        await noOverflow(page);
        await page.screenshot({ path: `${SHOTS}/passport-${width}-${lang}.png`, fullPage: true });
        // Opened in place: the two sources, no navigation, no request.
        await page.getByTestId('impact-method').locator('summary').click();
        await expect(page.getByTestId('impact-method').getByRole('link')).toHaveCount(2);
        if (width === 390)
          await page.screenshot({
            path: `${SHOTS}/passport-${width}-${lang}-method.png`,
            fullPage: true,
          });
        const origin = new URL(urls[0]!).origin;
        expect(seen.filter((u) => !u.startsWith(`${origin}/`))).toEqual([]);
        // Besides the page, only what the public QR edge passes: /_next/static/* and /icon.svg.
        expect(
          seen.filter(
            (u) => !u.startsWith(`${origin}/_next/static/`) && new URL(u).pathname !== '/icon.svg',
          ),
        ).toEqual([urls[0]!]);
        expect(await context.cookies()).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }
}

test('an unsupported or no browser language is English; German is German; the select switches in place', async ({
  browser,
}) => {
  {
    const { context, page } = await visitor(browser, 'de-DE,de;q=0.9');
    try {
      await page.goto(urls[0]!);
      await expect(page.getByTestId('bottle-passport')).toHaveAttribute('lang', 'de');
      await expect(page.getByText('Abgeschlossene Mehrwegzyklen')).toBeVisible();
    } finally {
      await context.close();
    }
  }
  for (const header of ['hu-HU,hu;q=0.9', 'sk', undefined]) {
    const { context, page } = await visitor(browser, header);
    try {
      await page.goto(urls[0]!);
      await expectLanguage(page, EN, 'en');
    } finally {
      await context.close();
    }
  }
  const { context, page } = await visitor(browser, 'hu-HU,hu;q=0.9');
  try {
    const documents: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'document' || r.method() !== 'GET') documents.push(r.url());
    });
    await page.goto(urls[0]!);
    await expect(page.getByTestId('reuse-cycles')).toBeVisible();
    const before = documents.length;
    const select = page.getByTestId('language-switch');
    await expect(select.locator('option')).toHaveCount(13);
    await select.selectOption('cs');
    await expectLanguage(page, CS, 'cs');
    await expect(page.getByRole('combobox', { name: 'Jazyk' })).toHaveValue('cs');
    for (const [lang, label] of [
      ['fr', 'Cycles de réutilisation terminés'],
      ['nb', 'Fullførte gjenbrukssykluser'],
      ['fi', 'Päättyneet uudelleenkäyttökierrot'],
    ] as const) {
      await select.selectOption(lang);
      await expect(page.getByTestId('bottle-passport')).toHaveAttribute('lang', lang);
      await expect(page.getByText(label)).toBeVisible();
    }
    await select.selectOption('en');
    await expectLanguage(page, EN, 'en');
    // No page load, no request that could write, no query string, no cookie.
    expect(documents.length).toBe(before);
    expect(page.url()).toBe(urls[0]);
    expect(await context.cookies()).toEqual([]);
  } finally {
    await context.close();
  }
});

test('a newly registered bottle shows 0 — the DTO, never demo data', async ({ browser }) => {
  const { context, page } = await visitor(browser, 'en');
  try {
    await page.goto(urls[1]!);
    await expect(page.getByTestId('reuse-cycles')).toHaveText('0');
  } finally {
    await context.close();
  }
});

test('unknown and malformed tokens are still a public 404 without links', async ({ browser }) => {
  const { context, page } = await visitor(browser, 'cs');
  try {
    for (const token of ['AAAAAAAAAAAAAAAAAAAAAA', 'not-a-token']) {
      const missing = await page.goto(`/q/${token}`);
      expect(missing?.status()).toBe(404);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Not found');
      await expect(page.getByRole('link')).toHaveCount(0);
    }
  } finally {
    await context.close();
  }
});

test('repeated GETs of the passport write nothing', async ({ browser }) => {
  const counts = () =>
    e2eRows<{ events: number; audit: number; requests: number; status: string }>(
      `SELECT (SELECT count(*)::int FROM "bottle_events") AS "events",
              (SELECT count(*)::int FROM "audit_events") AS "audit",
              (SELECT count(*)::int FROM "operation_requests") AS "requests",
              (SELECT string_agg(b."status"::text, ',')
                 FROM "bottles" b
                WHERE b."public_token" = '${urls[0]!.split('/').pop()!.replace(/'/g, '')}') AS "status"`,
    );
  const before = await counts();
  const { context, page } = await visitor(browser, 'cs');
  try {
    for (let i = 0; i < 3; i++) {
      expect((await page.goto(urls[0]!))?.status()).toBe(200);
      await expect(page.getByTestId('reuse-cycles')).toHaveText('0');
    }
  } finally {
    await context.close();
  }
  expect(await counts()).toEqual(before);
});
