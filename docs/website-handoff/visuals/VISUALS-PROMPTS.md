# AYVO – vizualizace pro webový prototyp: soubory a prompty (21. 12. 2026)

Dočasné fotorealistické vizualizace místo profesionálního focení (rozhodnutí majitele 21. 12.). Každý obrázek se na webu zobrazí s nenápadným štítkem **„Visualisation“**.

## Jak dodat

1. Pro každý řádek vygenerujte obrázek v uvedeném poměru stran. Rozlišení aspoň v uvedené velikosti; PNG, JPG i WebP jsou v pořádku.
2. Pojmenujte ho přesně podle sloupce **ID** (např. `care-hero.png`).
3. Nahrajte ho do této složky (`docs/website-handoff/visuals/`) ve větvi `docs/website-expansion`.
4. Já obrázky automaticky ořežu a převedu na WebP (desktop i mobil), zkontroluji je a nasadím na DEV.

**Práva:** generátor musí povolovat komerční použití výstupů a k výstupům musíte mít práva. Nepoužívejte fotky existujících hotelů ani loga. U produktu použijte jako referenci `ayvo-hero-products.webp` (`reference-ayvo-hero-products.webp` v této složce).

## Společný styl (připojte ke každému promptu)

> Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces

## Produkt (kde jsou lahve vidět)

> Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions

## Negativní prompt (pro všechny)

> no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

## Přehled souborů

| ID | Umístění na webu | Poměr / min. velikost | Alt text (EN) |
| --- | --- | --- | --- |
| `hospitality-hero` | Hospitality page hero (right) | 4:5 · 1600×2000 | Visualisation: a premium hotel bathroom with AYVO bottles in a wall holder |
| `hospitality-home` | Homepage – Hospitality section (left) | 4:5 · 1600×2000 | Visualisation: AYVO bottles in a hotel shower niche |
| `care-hero` | Care page hero (right) | 4:5 · 1600×2000 | Visualisation: an accessible senior-living bathroom with AYVO bottles |
| `care-scene` | Care page – scenario band | 16:9 · 2400×1350 | Visualisation: a morning round in a care residence with a crate of AYVO bottles |
| `workplace-hero` | Workplace page hero (right) | 4:5 · 1600×2000 | Visualisation: a premium high-traffic washroom with AYVO bottles |
| `workplace-scene` | Workplace page – scenario band | 16:9 · 2400×1350 | Visualisation: a busy-site washroom area with a crate of AYVO bottles |
| `active-hero` | Active page hero (right) | 4:5 · 1600×2000 | Visualisation: a premium spa shower with AYVO bottles |
| `active-scene` | Active page – scenario band | 16:9 · 2400×1350 | Visualisation: a fitness changing room with AYVO bottles in the showers |
| `education-hero` | Education page hero (right) | 4:5 · 1600×2000 | Visualisation: a bright university washroom with AYVO bottles |
| `education-scene` | Education page – scenario band | 16:9 · 2400×1350 | Visualisation: early morning at a school with a crate of AYVO bottles |
| `health-hero` | Health page hero (right) | 4:5 · 1600×2000 | Visualisation: a non-clinical visitor washroom in a clinic with AYVO bottles |
| `health-scene` | Health page – scenario band | 16:9 · 2400×1350 | Visualisation: a non-clinical clinic waiting area |
| `exchange` | Homepage – Product & design; How it works | 3:2 · 2400×1600 | Visualisation: exchanging a used AYVO bottle for a full one |
| `processing` | How it works – central processing | 3:2 · 2400×1600 | Visualisation: concept of central washing and refilling of AYVO bottles |
| `qr-macro` | Technology page | 1:1 · 1600×1600 | Visualisation: QR identity on an AYVO bottle label |
| `groups` | For Groups page – image band | 16:9 · 2400×1350 | Visualisation: one standard across many properties |
| `innovation` | Innovation & Partnerships page – image band | 16:9 · 2400×1350 | Visualisation: packaging and material development (concept) |
| `translucent` | Homepage – Product & design (future packaging) | 4:5 · 1600×2000 | Visualisation of planned translucent packaging – not an available product |

## Prompty jednotlivě

### `hospitality-hero` – Hospitality page hero (right)

**Poměr:** 4:5; **minimální velikost:** 1600×2000 px.

```
Premium hotel bathroom vanity in honed travertine with a light-oak frame, soft morning daylight from the left, a slim matte-black wall holder with two AYVO bottles beside the basin, folded white towel, small plant; elegant, quiet, five-star European feel. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `hospitality-home` – Homepage – Hospitality section (left)

**Poměr:** 4:5; **minimální velikost:** 1600×2000 px.

```
Close view of a luxury hotel shower niche in warm grey stone with a recessed shelf; a matte-black holder carries three AYVO bottles; rain shower out of focus; warm light, water droplets on stone. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `care-hero` – Care page hero (right)

**Poměr:** 4:5; **minimální velikost:** 1600×2000 px.

```
Calm bathroom of a contemporary senior-living residence: light oak, warm white walls, a sturdy grab rail, an accessible basin with a wall holder and two AYVO bottles, soft daylight, homely and dignified, no persons. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `care-scene` – Care page – scenario band

**Poměr:** 16:9; **minimální velikost:** 2400×1350 px.

```
Bright corridor of a modern care residence in the morning; a care trolley with a reusable crate of full AYVO bottles parked beside a door; wooden handrail, linen-coloured walls; only a care assistant's hands and sleeve visible. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `workplace-hero` – Workplace page hero (right)

**Poměr:** 4:5; **minimální velikost:** 1600×2000 px.

```
High-end office or airport washroom: a long honed-stone counter with several basins, integrated matte-black holders with AYVO bottles, architectural lighting lines, oak slats, mirrors with soft reflections, no people. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `workplace-scene` – Workplace page – scenario band

**Poměr:** 16:9; **minimální velikost:** 2400×1350 px.

```
Wide view of a contemporary terminal or shopping-centre washroom entrance corridor, stone and oak, calm architectural symmetry; a cleaning trolley with a reusable crate of AYVO bottles at the side; no people's faces, no signage. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `active-hero` – Active page hero (right)

**Poměr:** 4:5; **minimální velikost:** 1600×2000 px.

```
Premium spa changing area: dark slate and warm oak benches, a walk-in shower with a matte-black holder holding AYVO bottles, steam haze, soft warm light, rolled towels. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `active-scene` – Active page – scenario band

**Poměr:** 16:9; **minimální velikost:** 2400×1350 px.

```
Wide shot of an upscale fitness club changing room in the evening: oak lockers, stone floor, a row of showers each with a holder and AYVO bottles, calm after-peak atmosphere, no people. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `education-hero` – Education page hero (right)

**Poměr:** 4:5; **minimální velikost:** 1600×2000 px.

```
Bright modern university washroom: light terrazzo, birch plywood, large window with daylight, a row of basins with wall holders and AYVO bottles, clean and friendly, no people. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `education-scene` – Education page – scenario band

**Poměr:** 16:9; **minimální velikost:** 2400×1350 px.

```
Wide view of a contemporary school corridor near the washrooms in the early morning, daylight, wooden benches, a caretaker's trolley with a reusable crate of AYVO bottles; no children, no faces, no signage. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `health-hero` – Health page hero (right)

**Poměr:** 4:5; **minimální velikost:** 1600×2000 px.

```
Clearly non-clinical visitor washroom of a modern clinic: warm white walls, light oak, a calm stone basin with a wall holder and two AYVO bottles; no medical equipment, no clinical room, no patients. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `health-scene` – Health page – scenario band

**Poměr:** 16:9; **minimální velikost:** 2400×1350 px.

```
Wide shot of a calm clinic waiting area and corridor leading to visitor washrooms, warm natural materials, plants, daylight; clearly non-clinical, no medical equipment, no people's faces. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `exchange` – Homepage – Product & design; How it works

**Poměr:** 3:2; **minimální velikost:** 2400×1600 px.

```
Close-up of two hands exchanging bottles in a hotel bathroom: one hand places a full AYVO bottle into a matte-black wall holder, the other holds a used AYVO bottle; the pump stays on the bottle; a reusable crate softly out of focus; natural light. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `processing` – How it works – central processing

**Poměr:** 3:2; **minimální velikost:** 2400×1600 px.

```
Clean, modern central processing room: stainless-steel washing and filling equipment, reusable crates of white AYVO bottles on racks, soft industrial daylight, orderly and hygienic, no visible faces, no brand logos. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `qr-macro` – Technology page

**Poměr:** 1:1; **minimální velikost:** 1600×1600 px.

```
Macro photograph of the gold QR code on the black label of an AYVO bottle, shallow depth of field, warm side light, matte texture; the QR pattern must be abstract and not scannable. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `groups` – For Groups page – image band

**Poměr:** 16:9; **minimální velikost:** 2400×1350 px.

```
Elegant corridor of a premium hotel with a row of identical guest-room doors in oak and stone, warm evening light, sense of scale and consistency across properties; no signage, no numbers, no logos, no people. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `innovation` – Innovation & Partnerships page – image band

**Poměr:** 16:9; **minimální velikost:** 2400×1350 px.

```
Design studio table in warm daylight: material samples (frosted translucent plastic, recycled stone, oak), a translucent bottle prototype showing its fill level, sketches without readable text; calm, research-oriented, premium. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks

### `translucent` – Homepage – Product & design (future packaging)

**Poměr:** 4:5; **minimální velikost:** 1600×2000 px.

```
Studio still life on honed stone: a translucent frosted bottle with a visible amber fill level and a black pump next to the current white AYVO bottle, warm side light, dark warm background. Photorealistic architectural interior photograph, premium European design, natural daylight with soft warm accents, neutral palette (warm white, stone grey, oak, linen), honed natural stone and light oak, calm and uncluttered, shot on a full-frame camera, 35 mm lens, f/4, eye-level, subtle warm colour grading matching a black-and-gold brand, high dynamic range, no people's faces. Where bottles appear they are the AYVO bottle: a matte white cylindrical bottle of about 330 ml with a black pump, a black wrap-around label framed by thin gold lines, a small gold QR code; keep the label free of readable text (the wordmark is composited later); use the reference image ayvo-hero-products.webp for shape and proportions.
```

**Negativní prompt:** no logos, no brand names, no readable text, no hotel names, no signage, no people's faces, no children, no patients, no medical equipment, no glass-only packaging, no cartoon, no illustration, no CGI look, no fisheye, no oversaturation, no clutter, no watermarks
