// Functional QR codes for the Technology page (owner 2026-12-22): one per language, each opening the
// public bottle-passport demo in that language (https://ayvo.co/demo/?lang=<code>; demo.js validates
// the code). The demo is illustrative and never a bottle's identity, so this is not a bottle QR
// (ADR 0014 covers those). Written once into site/assets/img/qr/; re-run after a language change:
//   node apps/marketing/i18n/demo_qr.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const QRCode = createRequire(new URL('../../api/package.json', import.meta.url))('qrcode');
const LANGS = ['en', 'cs', 'de', 'fr', 'es', 'it', 'pl', 'nl', 'sv', 'da', 'nb', 'pt', 'fi'];
export const demoUrl = (lang) => `https://ayvo.co/demo/?lang=${lang}`;

const dir = new URL('../site/assets/img/qr/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const lang of LANGS) {
  const svg = await QRCode.toString(demoUrl(lang), {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    color: { dark: '#111111ff', light: '#ffffffff' },
  });
  writeFileSync(
    new URL(`ayvo-demo-${lang}.svg`, dir),
    svg.replace('<svg ', '<svg width="200" height="200" '),
  );
}
console.log(`wrote ${LANGS.length} QR codes`);
