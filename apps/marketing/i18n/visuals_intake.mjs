// Intake of the delivered visualisations (owner 2026-12-21): for every image of visuals.json,
// takes <intake>/<id>.(png|jpg|jpeg|webp), crops it to the exact ratio (centre), writes the
// desktop WebP (width × height, ≤ 180 KB) and the mobile WebP (half size, ≤ 90 KB) into the site,
// and reports what is missing or too small. An image with `mobile_crop` (owner 2026-12-22) gets its
// own phone crop instead: that region of the source (pixels, chosen so the whole bottles, the logo,
// the pumps and the holder lock stay in it) at `mobile_size`, ≤ 110 KB. Usage:
//   node visuals_intake.mjs <intake dir> <apps/marketing/site> <path to the sharp package> [id …]
// With ids, only those images are processed; the others stay as they are.
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [intake, site, sharpPath, ...only] = process.argv.slice(2);
const sharp = (await import(join(sharpPath, 'dist', 'index.mjs'))).default;
const { images } = JSON.parse(readFileSync(new URL('./visuals.json', import.meta.url), 'utf8'));
mkdirSync(join(site, 'assets/img/v'), { recursive: true });

const encode = async (src, w, h, out, budget, crop) => {
  for (const quality of [80, 74, 68, 62, 56, 50]) {
    const img = sharp(src);
    if (crop) img.extract({ left: crop[0], top: crop[1], width: crop[2], height: crop[3] });
    await img.resize(w, h, { fit: 'cover', position: 'attention' }).webp({ quality }).toFile(out);
    const size = statSync(out).size;
    if (size <= budget) return { quality, size };
  }
  return { quality: 50, size: statSync(out).size, over: true };
};

const report = [];
for (const v of images.filter((i) => !only.length || only.includes(i.id))) {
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
  const c = v.mobile_crop;
  if (c && (c[0] + c[2] > meta.width || c[1] + c[3] > meta.height)) {
    report.push(`BAD CROP ${v.id}: ${c} outside ${meta.width}×${meta.height}`);
    process.exitCode = 1;
    continue;
  }
  const m = c
    ? await encode(src, v.mobile_size[0], v.mobile_size[1], join(site, v.mobile), 110_000, c)
    : await encode(src, v.width / 2, v.height / 2, join(site, v.mobile), 90_000);
  report.push(
    `OK       ${v.id}: source ${meta.width}×${meta.height}${small ? ' (LOW RESOLUTION)' : ''}; ` +
      `desktop ${Math.round(d.size / 1024)} KB q${d.quality}${d.over ? ' OVER BUDGET' : ''}; ` +
      `mobile${c ? ' (own crop)' : ''} ${Math.round(m.size / 1024)} KB q${m.quality}${m.over ? ' OVER BUDGET' : ''}`,
  );
}
console.log(report.join('\n'));
