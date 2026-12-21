// Intake of the delivered visualisations (owner 2026-12-21): for every image of visuals.json,
// takes <intake>/<id>.(png|jpg|jpeg|webp), crops it to the exact ratio (centre), writes the
// desktop WebP (width × height, ≤ 180 KB) and the mobile WebP (half size, ≤ 90 KB) into the site,
// and reports what is missing or too small. Usage:
//   node visuals_intake.mjs <intake dir> <apps/marketing/site> <path to the sharp package>
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [intake, site, sharpPath] = process.argv.slice(2);
const sharp = (await import(join(sharpPath, 'dist', 'index.mjs'))).default;
const { images } = JSON.parse(readFileSync(new URL('./visuals.json', import.meta.url), 'utf8'));
mkdirSync(join(site, 'assets/img/v'), { recursive: true });

const encode = async (src, w, h, out, budget) => {
  for (const quality of [80, 74, 68, 62, 56, 50]) {
    await sharp(src)
      .resize(w, h, { fit: 'cover', position: 'attention' })
      .webp({ quality })
      .toFile(out);
    const size = statSync(out).size;
    if (size <= budget) return { quality, size };
  }
  return { quality: 50, size: statSync(out).size, over: true };
};

const report = [];
for (const v of images) {
  const src = ['png', 'jpg', 'jpeg', 'webp']
    .map((x) => join(intake, `${v.id}.${x}`))
    .find(existsSync);
  if (!src) {
    report.push(`MISSING  ${v.id}`);
    continue;
  }
  const meta = await sharp(src).metadata();
  const small = meta.width < v.width * 0.75 || meta.height < v.height * 0.75;
  const d = await encode(src, v.width, v.height, join(site, v.file), 180_000);
  const m = await encode(src, v.width / 2, v.height / 2, join(site, v.mobile), 90_000);
  report.push(
    `OK       ${v.id}: source ${meta.width}×${meta.height}${small ? ' (LOW RESOLUTION)' : ''}; ` +
      `desktop ${Math.round(d.size / 1024)} KB q${d.quality}${d.over ? ' OVER BUDGET' : ''}; ` +
      `mobile ${Math.round(m.size / 1024)} KB q${m.quality}${m.over ? ' OVER BUDGET' : ''}`,
  );
}
console.log(report.join('\n'));
