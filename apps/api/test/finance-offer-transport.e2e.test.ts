import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import type { EconomicSettingsOverview, OfferQuote } from '@ayvo/types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { domainError } from '../src/common/domain-error.js';
import { WeightsService } from '../src/catalog/weights.service.js';
import { CoreClient, dependencyUnavailable } from '../src/finance/core-client.js';
import { pragueDay } from '../src/finance/cost-rates.service.js';
import { setupFinanceDatabase } from '../src/finance/db-setup.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { createFinanceTestApp, type FinanceTestApp } from './support/finance-app.js';
import { labelingKit, type LabelingKit } from './support/labeling-fixtures.js';
import { adminDatabaseUrl, hasDatabase } from './support/test-app.js';

/**
 * Finance → Kalkulace nabídky: transport from the SAVED settings, programme and routes (official
 * routes only, never an import or the demo), in a Finance database of its own (created, migrated,
 * dropped here). Two different positions of exactly 73 bottles a month each, crates of 40
 * (ADR 0021), one delivery and one return a month, from zero:
 * - 36 500 guest nights a year (100 rooms × 365 days × 80 % × 1.25 guests) × 7.128 ml ÷ 12 ÷
 *   0.297 l usable (330 ml − 10 % residue) = exactly 73 bottles a month per position — the norm
 *   7.128 ml is chosen for that whole number (a fictional norm, not a measurement);
 * - month 1: 2 + 2 crates, 160 bottles, 146 used, 14 left;
 * - transport priced from the year's plan ÷ 12 with the stock carried over: ceil(73 × 12 / 40) =
 *   22 crates a year per position, 44 in all (never 4 × 12), by the automatically selected
 *   per-crate rates of each direction.
 * Then one price changed in the settings reprices the same offer (history kept), and the reasons
 * a direction is not priced — each direction on its own. Fictional values only.
 */
const apiRoot = resolve(import.meta.dirname, '..');
const S = '/api/admin/finance/economic-settings';
const Q = '/api/admin/finance/offer-quote/preview';
const withDb = (url: string, db: string) =>
  Object.assign(new URL(url), { pathname: `/${db}` }).toString();
const withRole = (url: string, role: string, password: string) =>
  Object.assign(new URL(url), { username: role, password }).toString();
const shift = (day: string, days: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Fictional settings (method A labour, EUR at 25 CZK, no filling loss so the first fill is whole). */
const VALUES: Record<string, string> = {
  bottleMl: '330',
  residualPercent: '10',
  fillLossPercent: '0',
  crateCapacity: '40',
  crateRoundsInCirculation: '2',
  setsInCirculation: '2',
  labourPerExchangeCzk: '15',
  washingTechPerExchangeCzk: '5',
  damagePerExchangeCzk: '2',
  otherOpsPerRoomMonthCzk: '10',
  inboundFreightPerRoomMonthCzk: '12.5',
  hotelFixedMonthCzk: '5000',
  bottleCzk: '20',
  pumpCzk: '9',
  labelCzk: '2',
  crateCzk: '250',
  holderCzk: '500',
  holdersPerRoom: '1',
  brandingPerHotelCzk: '0',
  installationPerRoomCzk: '0',
  paybackMonths: '24',
  targetMarginPercent: '30',
  commercialReservePercent: '0',
  commissionPercent: '0',
  priceStep: '0.10',
  fxCzkPerEur: '25',
};
const recipe = (ref: string) => ({
  ref,
  label: `Fiktivní receptura ${ref}`,
  catalogProductCode: null,
  price: {
    amount: '30',
    currency: 'EUR',
    perLitres: '5',
    source: 'fiktivní ceník',
    status: 'CONFIRMED',
  },
});
const position = (key: string, recipeRef: string) => ({
  key,
  label: `Pozice ${key}`,
  recipeRef,
  normsMl: { LOW: '7.128', MID: '7.128', PLAN: '7.128', HIGH: '7.128' },
  normsSource: 'fiktivní norma pro přesně 73 lahví měsíčně',
  normsStatus: 'CONFIRMED',
});
/** Two different positions (each its own recipe), never one product counted twice. */
const PROGRAM = {
  code: 'STK73',
  label: 'Fiktivní program 73 + 73',
  recipes: [recipe('R1'), recipe('R2')],
  products: [position('SOAP', 'R1'), position('SHOWER', 'R2')],
};

type Direction = 'OUTBOUND' | 'RETURN';
interface RateOpts {
  source?: 'QUOTE' | 'TEST';
  pallet?: boolean;
  postal?: [string, string] | null;
  effectiveFrom?: string;
  bands?: { fromKg: string; toKg: string; price: string }[];
}

describe.skipIf(!hasDatabase)(
  'Kalkulace nabídky: doprava z uložených sazeb (73 + 73, po 40)',
  () => {
    const suffix = randomBytes(5).toString('hex');
    const dbName = `ayvo_fintra_${suffix}`;
    const roles = {
      ownerRole: `ayvo_fintra_${suffix}_owner`,
      ownerPassword: randomBytes(24).toString('hex'),
      runtimeRole: `ayvo_fintra_${suffix}`,
      runtimePassword: randomBytes(24).toString('hex'),
      runtimeConnections: 20,
    };
    const sfx = suffix.slice(0, 5).toUpperCase();
    const site = (x: string) => `ZZ-T${x}-${sfx}`;
    let server: PrismaClient;
    let f: FinanceTestApp;
    const today = pragueDay();

    const overview = async () => (await f.get(S).expect(200)).body as EconomicSettingsOverview;
    const row = async (key: string) => (await overview()).rows.find((r) => r.key === key)!;
    const quote = async (body: object) => {
      const res = await f.post(Q).send(body);
      expect(res.status, JSON.stringify(res.body).slice(0, 500)).toBe(200);
      return res.body as OfferQuote;
    };
    const set = async (key: string, value: string, expected: number | null = null) =>
      f
        .post(`${S}/versions`)
        .send({
          requestId: randomUUID(),
          key,
          value,
          costRateSubject: null,
          status: key === 'fxCzkPerEur' ? 'ESTIMATED' : 'CONFIRMED',
          effectiveFrom: today,
          source: 'fiktivní hodnota testu',
          note: null,
          expectedRevision: expected,
        })
        .expect(201);

    /** A rate line and its zone route by the official routes; returns the rate's code. */
    const rateAndRoute = async (
      siteCode: string,
      country: string,
      direction: Direction,
      price: string,
      o: RateOpts = {},
    ) => {
      const postal = o.postal ?? null;
      const rate = await f.post('/api/admin/finance/transport-rates').send({
        requestId: randomUUID(),
        carrier: 'PPL',
        service: `E2E doprava ${direction} ${randomUUID().slice(0, 4)}`,
        siteCode,
        countryCode: country,
        postalFrom: postal?.[0] ?? null,
        postalTo: postal?.[1] ?? null,
        direction,
        model: o.pallet ? 'PALLET_BAND' : 'PER_CRATE',
        palletUnit: o.pallet ? 'PER_PALLET' : null,
        version: {
          effectiveFrom: o.effectiveFrom ?? today,
          source: o.source ?? 'QUOTE',
          cratePrice: o.pallet ? null : price,
          cratesPerPallet: o.pallet ? 20 : null,
          palletTareKg: o.pallet ? '25' : null,
          palletLengthMm: null,
          palletWidthMm: null,
          palletHeightMm: null,
          stackable: null,
          volumetricKgPerM3: null,
          minChargeableKg: null,
          chargeableStepKg: null,
          bands: o.bands ?? (o.pallet ? [{ fromKg: '0', toKg: '1000', price }] : []),
          surcharges: [],
          reason: 'fiktivní sazba testu',
        },
      });
      expect(rate.status, JSON.stringify(rate.body)).toBe(201);
      const code = (rate.body as { code: string }).code;
      const route = await f.post('/api/admin/finance/transport-routes').send({
        requestId: randomUUID(),
        scope: 'ZONE',
        direction,
        siteCode,
        countryCode: country,
        postalFrom: postal?.[0] ?? null,
        postalTo: postal?.[1] ?? null,
        hotelId: null,
        version: { effectiveFrom: today, rateCode: code, reason: 'fiktivní trasa testu' },
      });
      expect(route.status, JSON.stringify(route.body)).toBe(201);
      return code;
    };

    /** The offer from zero: hotel, price and the programme code — no estimates, no import. */
    const offer = (hotel: object = {}) => ({
      currency: 'EUR',
      pricing: { mode: 'MANUAL', manualPricePerRoomMonth: '25.00' },
      programCode: PROGRAM.code,
      hotels: [
        {
          name: 'Fiktivní hotel 73',
          countryCode: 'SE',
          siteCode: site('A'),
          count: 1,
          rooms: 100,
          occupancyPercent: '80',
          guestsPerOccupiedRoom: '1.25',
          operatingDays: 365,
          deliveriesPerMonth: 1,
          returnsPerMonth: 1,
          ...hotel,
        },
      ],
    });
    const ln = (q: OfferQuote, key: string) => q.hotels[0]!.lines.find((l) => l.key === key);
    const out = (q: OfferQuote) => ln(q, 'TRANSPORT_OUTBOUND')!;
    const back = (q: OfferQuote) => ln(q, 'TRANSPORT_RETURN')!;

    let rateOut = '';
    let rateBack = '';

    beforeAll(async () => {
      server = new PrismaClient({
        adapter: new PrismaPg({ connectionString: withDb(adminDatabaseUrl!, 'postgres') }),
      });
      await server.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
      const isoUrl = withDb(adminDatabaseUrl!, dbName);
      const iso = new PrismaClient({ adapter: new PrismaPg({ connectionString: isoUrl }) });
      try {
        await setupFinanceDatabase(iso, roles);
      } finally {
        await iso.$disconnect();
      }
      execFileSync(
        resolve(apiRoot, 'node_modules/.bin/prisma'),
        ['migrate', 'deploy', '--config', 'prisma-finance.config.ts'],
        {
          cwd: apiRoot,
          env: {
            ...process.env,
            FINANCE_MIGRATE_DATABASE_URL: `${withRole(isoUrl, roles.ownerRole, roles.ownerPassword)}?schema=finance`,
          },
          stdio: 'pipe',
        },
      );
      f = await createFinanceTestApp({
        finance: {
          FINANCE_DATABASE_URL: withRole(isoUrl, roles.runtimeRole, roles.runtimePassword),
        },
      });
      for (const [key, value] of Object.entries(VALUES)) await set(key, value);
      await f
        .post(`${S}/programs`)
        .send({
          requestId: randomUUID(),
          program: PROGRAM,
          effectiveFrom: today,
          source: 'fiktivní program testu',
          note: null,
          expectedRevision: null,
        })
        .expect(201);
      rateOut = await rateAndRoute(site('A'), 'SE', 'OUTBOUND', '100');
      rateBack = await rateAndRoute(site('A'), 'SE', 'RETURN', '40');
    }, 180_000);

    afterAll(async () => {
      await f?.close();
      if (server) {
        await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
        for (const role of [roles.runtimeRole, roles.ownerRole])
          await server.$executeRawUnsafe(`DROP ROLE IF EXISTS "${role}"`);
        const [left] = await server.$queryRaw<{ dbs: number; roles: number }[]>`
        SELECT (SELECT count(*)::int FROM pg_database WHERE datname = ${dbName}) AS dbs,
               (SELECT count(*)::int FROM pg_roles WHERE rolname LIKE ${`ayvo_fintra_${suffix}%`}) AS roles`;
        await server.$disconnect();
        expect(left).toEqual({ dbs: 0, roles: 0 });
      }
    });

    it('73 + 73 at 40 from zero: 2 + 2 crates, 160 bottles, 14 left; 2 rounds of crates; both directions by the selected rates', async () => {
      const q = await quote(offer());
      const h = q.hotels[0]!;
      expect(h.guestNightsYear).toBe('36500');
      expect(h.exchangesMonth).toBe('146');
      expect(h.siteCode).toBe(site('A'));
      expect(h.cratesPerDelivery).toBe(4);
      expect(q.simulation[0]).toMatchObject({
        month: 1,
        deliveredBottles: 160,
        consumedBottles: '146',
        stockEndBottles: '14',
      });
      // Investment, 2 rounds of crates: 4 × 2 = 8 crates × 250; 2 sets × 100 rooms × 2 positions
      // = 400 bottles × (20 + 9 + 2); 100 holders × 500; first fill 2 × 100 × 0.33 l × 150 CZK/l
      // (30 EUR / 5 l × 25) per position = 9 900 × 2.
      expect(ln(q, 'EQUIPMENT')!.source).toContain('Přepravky v oběhu 8 × 250 Kč');
      expect(h.investmentCzk).toBe('84200.00');
      // The year's plan ÷ 12, stock carried: 22 + 22 = 44 crates a year (never 4 × 12 = 48).
      expect(out(q).amount).toBe('366.67'); // 44 × 100 / 12
      expect(back(q).amount).toBe('146.67'); // 44 × 40 / 12
      for (const l of [out(q), back(q)]) {
        expect(l.source).toContain(
          `Provozovna ${site('A')}; trasy: tam ${rateOut}, zpět ${rateBack}`,
        );
        expect(l.source).toContain('plánovací předpoklad');
        expect(l.estimated).toBe(true);
      }
      expect(q.warnings.join(' ')).not.toContain('PSČ');
    });

    it('one price changed in the settings reprices the same offer; the history keeps both versions', async () => {
      const before = await quote(offer());
      const rev = (await row('crateCzk')).history.reduce((m, x) => Math.max(m, x.revision), 0);
      await set('crateCzk', '260', rev);
      const after = await quote(offer());
      expect(ln(after, 'EQUIPMENT')!.source).toContain('Přepravky v oběhu 8 × 260 Kč');
      expect(Number(after.hotels[0]!.investmentCzk) - Number(before.hotels[0]!.investmentCzk)).toBe(
        80,
      );
      expect(out(after).amount).toBe(out(before).amount);
      expect(back(after).amount).toBe(back(before).amount);
      const history = (await row('crateCzk')).history.map((x) => x.value).sort();
      expect(history).toEqual(['250', '260']);
    });

    it('a missing return route: the delivery is priced, the return names the missing route', async () => {
      await rateAndRoute(site('B'), 'NO', 'OUTBOUND', '100');
      const q = await quote(offer({ countryCode: 'NO', siteCode: site('B') }));
      expect(out(q).amount).toBe('366.67');
      expect(back(q).amount).toBeNull();
      expect(back(q).source).toContain(`Provozovna ${site('B')}: chybí trasa zpět do NO`);
      expect(back(q).source).toContain('lze zadat doložený odhad');
    });

    it('a pallet tariff without weights: full delivery and the return with bottles named apart, never priced', async () => {
      await rateAndRoute(site('C'), 'DK', 'OUTBOUND', '2000', { pallet: true });
      await rateAndRoute(site('C'), 'DK', 'RETURN', '1500', { pallet: true });
      const q = await quote(offer({ countryCode: 'DK', siteCode: site('C') }));
      expect(out(q).amount).toBeNull();
      expect(back(q).amount).toBeNull();
      expect(out(q).source).toContain('potřebuje hmotnost plné bedny (závoz)');
      expect(back(q).source).toContain('potřebuje hmotnost vratky (bedna s lahvemi)');
      expect(q.trust).toBe('INCOMPLETE');
    });

    it('a TEST tariff is shown, never counted; the other direction stays priced on its own', async () => {
      const test = await rateAndRoute(site('D'), 'FI', 'OUTBOUND', '100', { source: 'TEST' });
      await rateAndRoute(site('D'), 'FI', 'RETURN', '40');
      const q = await quote(offer({ countryCode: 'FI', siteCode: site('D') }));
      expect(out(q).amount).toBeNull();
      expect(out(q).source).toContain(`sazba ${test} je TEST tarif (orientačně 366.67 Kč/měsíc)`);
      expect(back(q).amount).toBe('146.67');
      // A documented estimate fills the TEST direction — it replaces no priced tariff, so it says so not.
      const e = await quote(
        offer({
          countryCode: 'FI',
          siteCode: site('D'),
          transportOutboundEstimate: {
            value: '500',
            source: 'doložený odhad testu',
            status: 'ESTIMATED',
          },
        }),
      );
      expect(out(e).amount).toBe('500.00');
      expect(out(e).source).not.toContain('nahrazuje');
    });

    it('a documented estimate over a priced route replaces that tariff in this simulation only', async () => {
      const q = await quote(
        offer({
          transportReturnEstimate: {
            value: '90',
            source: 'doložený odhad testu',
            status: 'ESTIMATED',
          },
        }),
      );
      expect(back(q).amount).toBe('90.00');
      expect(back(q).source).toContain(`nahrazuje trasu – sazbu ${rateBack} – jen v této simulaci`);
      expect(out(q).amount).toBe('366.67');
      // One written price for the whole trip counts once: no direction lines beside it.
      const j = await quote(
        offer({
          transportJointEstimate: {
            value: '600',
            source: 'doložená cena cesty',
            status: 'ESTIMATED',
          },
        }),
      );
      const transport = j.hotels[0]!.lines.filter((l) => l.group === 'TRANSPORT');
      expect(transport.map((l) => [l.key, l.amount])).toEqual([['TRANSPORT_JOINT', '600.00']]);
    });

    it('a rate without a version in force today: named, not priced', async () => {
      const code = await rateAndRoute(site('E'), 'IS', 'OUTBOUND', '100', {
        effectiveFrom: shift(today, 30),
      });
      await rateAndRoute(site('E'), 'IS', 'RETURN', '40');
      const q = await quote(offer({ countryCode: 'IS', siteCode: site('E') }));
      expect(out(q).amount).toBeNull();
      expect(out(q).source).toContain(`sazba ${code} nemá verzi platnou k dnešku`);
      expect(back(q).amount).toBe('146.67');
    });

    it('the postal code is asked for only where it decides', async () => {
      await rateAndRoute(site('F'), 'EE', 'OUTBOUND', '100', { postal: ['10000', '19999'] });
      await rateAndRoute(site('F'), 'EE', 'RETURN', '40');
      const none = await quote(offer({ countryCode: 'EE', siteCode: site('F') }));
      expect(out(none).source).toContain('jsou jen pro rozsahy PSČ – zadejte PSČ hotelu');
      expect(back(none).amount).toBe('146.67');
      expect(none.warnings.join(' ')).toContain('zadejte PSČ');
      const outside = await quote(
        offer({ countryCode: 'EE', siteCode: site('F'), postalCode: '99999' }),
      );
      expect(out(outside).source).toContain('chybí trasa tam do EE pro PSČ 99999');
      expect(outside.warnings.join(' ')).not.toContain('zadejte PSČ');
      const inside = await quote(
        offer({ countryCode: 'EE', siteCode: site('F'), postalCode: '15000' }),
      );
      expect(out(inside).amount).toBe('366.67');
      // Whole-country routes need no postal code: never asked for.
      const plain = await quote(offer());
      expect(plain.warnings.join(' ')).not.toContain('PSČ');
    });

    // --- catalogue weights (owner 2026-12-29) ---
    // Core catalogue by its official routes: two products of crates of 40, finished bottle 380 g,
    // tare 1 200 g, no extra packaging; empty bottle = body 28.4 + label 0.6 + pump 12 g.
    // Full crate = 40 × 380 + 1 200 = 16 400 g; returned crate = 1 200 + 40 × 41 = 2 840 g.
    const core = () => request(f.core.app.getHttpServer());
    const measured = {
      requestId: '',
      measuredOn: today,
      method: 'váha (test)',
      correctionOf: null,
      correctionReason: null,
    };
    const weigh = async (path: string, body: object) =>
      core()
        .post(`/api/admin/catalog/${path}`)
        .send({ ...measured, requestId: randomUUID(), ...body })
        .expect(201);
    const catalogue = async (capacity: number, pump: boolean, bottleG = '380', pumpG = '12') => {
      const kit: LabelingKit = await labelingKit(f.core, { capacity });
      await weigh(`products/${kit.productCode}/weights`, {
        recipeVersion: 1,
        massG: bottleG,
        bottlesWeighed: 10,
      });
      await weigh(`crate-types/${kit.crateTypeCode}/tare`, {
        massG: '1200',
        configuration: 'prázdná bedna',
      });
      await weigh(`crate-types/${kit.crateTypeCode}/dimensions`, {
        subject: 'SHIPPING_PACKAGE',
        lengthMm: 600,
        widthMm: 400,
        heightMm: 300,
        extraPackaging: 'NONE',
        extraDescription: null,
        extraMassG: null,
        extraItemCode: null,
        extraInTare: null,
      });
      await weigh('components/NEW_BOTTLE/weights', { massG: '28.4', sampleVolume: null });
      await weigh(`components/${kit.labelItemCode}/weights`, {
        massG: '0.6',
        sampleVolume: null,
      });
      const pumpCode = (await f.core.prisma.inventoryItem.findUniqueOrThrow({
        where: { id: kit.pumpItemId },
      }))!.code;
      if (pump) await weigh(`components/${pumpCode}/weights`, { massG: pumpG, sampleVolume: null });
      return { kit, pumpCode };
    };
    const linked = (code: string, ...links: string[]) => ({
      ...PROGRAM,
      code,
      // A linked recipe takes its fill price from the catalogue product's rate (never both).
      recipes: PROGRAM.recipes.map((r, i) =>
        links[i] ? { ...r, catalogProductCode: links[i], price: null } : r,
      ),
    });
    const save = (program: object) =>
      f
        .post(`${S}/programs`)
        .send({
          requestId: randomUUID(),
          program,
          effectiveFrom: today,
          source: 'fiktivní program testu',
          note: null,
          expectedRevision: null,
        })
        .expect(201);

    it('weights from the catalogue (owner 2026-12-29): W1 full crate out, the derived return back — pallet tariffs priced; an unknown part named, never 0', async () => {
      const a = await catalogue(40, true);
      const b = await catalogue(40, false); // its pump not weighed yet
      await save(linked('STKW', a.kit.productCode, b.kit.productCode));
      // Pallets of 20 crates (tare 25 kg), two bands each way that tell the weights apart: a visit
      // carries 2–4 crates per position pair, so out 2–4 × 16.4 + 25 = 57.8–90.6 kg (> 50) and
      // back 2–4 × 2.84 + 25 = 30.68–36.36 kg (≤ 50). A full crate taken for a return would cost 9 999.
      const bands = (low: string, high: string) => [
        { fromKg: '0', toKg: '50', price: low },
        { fromKg: '50.001', toKg: '1000', price: high },
      ];
      await rateAndRoute(site('K'), 'NL', 'OUTBOUND', '', {
        pallet: true,
        bands: bands('999', '2000'),
      });
      await rateAndRoute(site('K'), 'NL', 'RETURN', '', {
        pallet: true,
        bands: bands('1500', '9999'),
      });
      const nl = (programCode: string) => ({
        ...offer({ countryCode: 'NL', siteCode: site('K') }),
        programCode,
      });
      // Without links (STK73) nothing is taken from the catalogue: named, not priced.
      const unlinked = await quote(nl(PROGRAM.code));
      expect(out(unlinked).amount).toBeNull();
      expect(out(unlinked).source).toContain('receptury programu bez vazby na katalogový produkt');
      // Out priced by W1's full crate; back named: B's pump is not weighed.
      const partly = await quote(nl('STKW'));
      expect(out(partly).amount).toBe('2000.00'); // 12 visits × 1 pallet × 2 000 ÷ 12
      // The priced pallet names the product and kg per crate it was weighed with.
      expect(out(partly).source).toContain(
        `kg na bednu z katalogu W1 – plná bedna: ${a.kit.productCode} 16.4 kg, ${b.kit.productCode} 16.4 kg`,
      );
      expect(back(partly).amount).toBeNull();
      expect(back(partly).source).toContain(
        `${b.kit.productCode}: chybí vážení komponenty ${b.pumpCode}`,
      );
      // The pump weighed: the return is priced from the derived returned crate.
      await weigh(`components/${b.pumpCode}/weights`, { massG: '12', sampleVolume: null });
      const whole = await quote(nl('STKW'));
      expect(back(whole).amount).toBe('1500.00');
      expect(back(whole).source).toContain(
        `vratka odvozená (tára + prázdné lahve s pumpičkou a etiketou, bez zbytků náplně): ${a.kit.productCode} 2.84 kg, ${b.kit.productCode} 2.84 kg`,
      );
      // A weight of another crate size is never rescaled: named, not priced.
      const c = await catalogue(24, true);
      await save(linked('STKW24', c.kit.productCode, a.kit.productCode));
      const other = await quote(nl('STKW24'));
      expect(out(other).amount).toBeNull();
      expect(out(other).source).toContain(
        `${c.kit.productCode}: hmotnost z katalogu je pro bednu po 24, kalkulace plánuje po 40`,
      );
    });

    it('A and B of different weights: each product keeps its own kg per crate — the pallet bands catch a swap of products or of full for return', async () => {
      // A: finished bottle 380 g, pump 12 g → full 16.4 kg, return 1 200 + 40 × 41 = 2.84 kg.
      // B: finished bottle 150 g, pump 60 g → full 7.2 kg, return 1 200 + 40 × 89 = 4.76 kg.
      // B is used three times as fast (219 bottles a month): per visit A 2 (1) and B 6 (5) crates.
      // Per visit out 25 + 16.4 a + 7.2 b = 77.4–101 kg (A/B swapped: 114.2–137.8); back
      // 25 + 2.84 a + 4.76 b = 51.64–59.24 kg (swapped: 43.96–51.56; full crates: 77.4–101).
      const a = await catalogue(40, true, '380', '12');
      const b = await catalogue(40, true, '150', '60');
      const program = {
        ...linked('STKAB', a.kit.productCode, b.kit.productCode),
        products: [
          position('SOAP', 'R1'),
          {
            ...position('SHOWER', 'R2'),
            normsMl: { LOW: '21.384', MID: '21.384', PLAN: '21.384', HIGH: '21.384' },
          },
        ],
      };
      await save(program);
      await rateAndRoute(site('M'), 'BE', 'OUTBOUND', '', {
        pallet: true,
        bands: [
          { fromKg: '0', toKg: '110', price: '2000' },
          { fromKg: '110.001', toKg: '1000', price: '9999' },
        ],
      });
      await rateAndRoute(site('M'), 'BE', 'RETURN', '', {
        pallet: true,
        bands: [
          { fromKg: '0', toKg: '51.6', price: '9999' },
          { fromKg: '51.601', toKg: '60', price: '1500' },
          { fromKg: '60.001', toKg: '1000', price: '7777' },
        ],
      });
      const q = await quote({
        ...offer({ countryCode: 'BE', siteCode: site('M') }),
        programCode: 'STKAB',
      });
      expect(out(q).amount).toBe('2000.00');
      expect(back(q).amount).toBe('1500.00');
      expect(out(q).source).toContain(
        `plná bedna: ${a.kit.productCode} 16.4 kg, ${b.kit.productCode} 7.2 kg`,
      );
      expect(back(q).source).toContain(
        `bez zbytků náplně): ${a.kit.productCode} 2.84 kg, ${b.kit.productCode} 4.76 kg`,
      );
    });

    it('weights are asked only after the routes, only for a pallet direction in use — once per offer; per-crate, estimates and an independent direction survive the core', async () => {
      const a = await catalogue(40, true);
      const b = await catalogue(40, true);
      await save(linked('STKQ', a.kit.productCode, b.kit.productCode));
      const spy = vi.spyOn(f.app.get(CoreClient), 'shippingReferences');
      const est = { value: '300', source: 'doložený odhad testu', status: 'ESTIMATED' };
      const at = (countryCode: string, x: string, hotel: object = {}) => ({
        ...offer({ countryCode, siteCode: site(x), ...hotel }),
        programCode: 'STKQ',
      });
      try {
        // Per-crate both ways: never asked (a core failure could not touch it).
        await rateAndRoute(site('N'), 'DK', 'OUTBOUND', '100');
        await rateAndRoute(site('N'), 'DK', 'RETURN', '40');
        spy.mockClear();
        const dk = await quote(at('DK', 'N'));
        expect(spy).not.toHaveBeenCalled();
        expect(out(dk).amount).toBe('366.67');
        expect(back(dk).amount).toBe('146.67');
        expect(out(dk).source).not.toContain('kg na bednu');
        // Mixed: pallet out, per-crate back. An estimate or one joint price for the pallet
        // direction: never asked.
        await rateAndRoute(site('P'), 'FI', 'OUTBOUND', '', {
          pallet: true,
          bands: [{ fromKg: '0', toKg: '1000', price: '2000' }],
        });
        await rateAndRoute(site('P'), 'FI', 'RETURN', '40');
        spy.mockClear();
        const fiEst = await quote(at('FI', 'P', { transportOutboundEstimate: est }));
        await quote(at('FI', 'P', { transportJointEstimate: est }));
        expect(spy).not.toHaveBeenCalled();
        expect(out(fiEst).amount).toBe('300.00');
        expect(back(fiEst).amount).toBe('146.67');
        // Two hotel rows needing kg: one batch for the offer.
        spy.mockClear();
        const two = at('FI', 'P');
        const both = await quote({
          ...two,
          hotels: [two.hotels[0], { ...two.hotels[0], name: 'Druhý' }],
        });
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0]![1]).toEqual([a.kit.productCode, b.kit.productCode]);
        expect(both.hotels[1]!.lines.find((l) => l.key === 'TRANSPORT_OUTBOUND')!.amount).toBe(
          '2000.00',
        );
        // The core unavailable: the pallet direction is not priced and says why; the per-crate
        // return and the rest of the offer stand.
        spy.mockRejectedValueOnce(dependencyUnavailable());
        const down = await quote(at('FI', 'P'));
        expect(out(down).amount).toBeNull();
        expect(out(down).source).toContain('vážení z katalogu je teď nedostupné');
        expect(back(down).amount).toBe('146.67');
        // 401/403 are the user's answer, never "a missing weight".
        spy.mockRejectedValueOnce(domainError(403, 'FORBIDDEN', 'Přístup odepřen'));
        const denied = await f.post(Q).send(at('FI', 'P'));
        expect(denied.status).toBe(403);
        // An older core (no capacity — absent or null) with a non-zero weight: never used.
        const old = (extra: object) =>
          [a, b].map((k) => ({
            productCode: k.kit.productCode,
            expectedPackageG: '16400',
            missing: [],
            ...extra,
          }));
        for (const answer of [old({}), old({ crateCapacity: null })]) {
          spy.mockResolvedValueOnce(answer);
          const q = await quote(at('FI', 'P'));
          expect(out(q).amount).toBeNull();
          expect(out(q).source).toContain(
            `${a.kit.productCode}: AYVO OS neposílá kapacitu bedny k hmotnosti (starší verze jádra)`,
          );
          expect(back(q).amount).toBe('146.67');
        }
        // The current core: a product truly not in the catalogue is named as such.
        spy.mockResolvedValueOnce([
          {
            productCode: a.kit.productCode,
            expectedPackageG: null,
            missing: ['PRODUCT'],
            crateCapacity: null,
            expectedReturnG: null,
            returnMissing: ['PRODUCT'],
          },
        ]);
        const gone = await quote(at('FI', 'P'));
        expect(out(gone).source).toContain(`${a.kit.productCode}: produkt není v katalogu`);
        expect(out(gone).source).toContain(`${b.kit.productCode}: AYVO OS pro produkt nevrátil`);
      } finally {
        spy.mockRestore();
      }
    });

    it('the core contract: an unknown product is PRODUCT, a real one has its capacity', async () => {
      const a = await catalogue(40, true);
      const ask = () =>
        request(f.core.app.getHttpServer())
          .post('/api/internal/v1/finance/catalog/shipping-references')
          .set('authorization', `Bearer ${f.env.FINANCE_SERVICE_TOKEN}`)
          .set('x-ayvo-session', 'finance-test-session')
          .send({ productCodes: [a.kit.productCode, `ZZ-NONE-${sfx}`] });
      const res = await ask();
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const [known, none] = res.body as { crateCapacity: number | null; missing: string[] }[];
      expect(known!.crateCapacity).toBe(40);
      expect(none!.missing).toEqual(['PRODUCT']);
      // Any other fault is never "a missing product": the call fails without internals (Finance
      // then says "unavailable").
      const spy = vi
        .spyOn(f.core.app.get(WeightsService), 'productWeights')
        .mockRejectedValueOnce(new Error('interní detail testu'));
      try {
        const broken = await ask();
        expect(broken.status).toBe(500);
        expect(JSON.stringify(broken.body)).not.toContain('interní detail');
      } finally {
        spy.mockRestore();
      }
    });

    it('a TEST pallet tariff without weights stays visible as TEST with why it is not available, no number', async () => {
      const o = await rateAndRoute(site('G'), 'LV', 'OUTBOUND', '2000', {
        pallet: true,
        source: 'TEST',
      });
      const r = await rateAndRoute(site('G'), 'LV', 'RETURN', '1500', {
        pallet: true,
        source: 'TEST',
      });
      const q = await quote(offer({ countryCode: 'LV', siteCode: site('G') }));
      expect(out(q).amount).toBeNull();
      expect(back(q).amount).toBeNull();
      expect(out(q).source).toContain(`sazba ${o} je TEST tarif`);
      expect(out(q).source).toContain('potřebuje hmotnost plné bedny (závoz)');
      expect(back(q).source).toContain(`sazba ${r} je TEST tarif`);
      expect(back(q).source).toContain('potřebuje hmotnost vratky (bedna s lahvemi)');
      // Nothing was computed: no orientation figure.
      expect(out(q).source).not.toContain('orientačně');
      expect(back(q).source).not.toContain('orientačně');
    });

    it('an estimated or jointly priced direction asks for no postal code or site; only the direction that needs one is named', async () => {
      const est = { value: '300', source: 'doložený odhad testu', status: 'ESTIMATED' };
      const psc = (q: OfferQuote) => q.warnings.filter((w) => w.includes('PSČ')).join(' ');
      // LT: outbound for postal ranges only, return for the whole country.
      await rateAndRoute(site('H'), 'LT', 'OUTBOUND', '100', { postal: ['10000', '19999'] });
      await rateAndRoute(site('H'), 'LT', 'RETURN', '40');
      const lt = { countryCode: 'LT', siteCode: site('H') };
      const lt0 = await quote(offer(lt));
      expect(psc(lt0)).toContain('(směr tam)');
      expect(psc(lt0)).not.toContain('zpět');
      expect(psc(await quote(offer({ ...lt, transportOutboundEstimate: est })))).toBe('');
      expect(psc(await quote(offer({ ...lt, transportJointEstimate: est })))).toBe('');
      // PL: both directions for postal ranges only; an estimated return leaves only "tam".
      await rateAndRoute(site('H'), 'PL', 'OUTBOUND', '100', { postal: ['10000', '19999'] });
      await rateAndRoute(site('H'), 'PL', 'RETURN', '40', { postal: ['10000', '19999'] });
      const pl = { countryCode: 'PL', siteCode: site('H') };
      expect(psc(await quote(offer(pl)))).toContain('(směr tam i zpět)');
      const plBack = await quote(offer({ ...pl, transportReturnEstimate: est }));
      expect(psc(plBack)).toContain('(směr tam)');
      expect(psc(plBack)).not.toContain('zpět');
      expect(back(plBack).amount).toBe('300.00');
      expect(out(plBack).source).toContain('zadejte PSČ hotelu');
      // CH: two sites with routes and none chosen — a site is asked for only for a direction in use.
      await rateAndRoute(site('I'), 'CH', 'OUTBOUND', '100');
      await rateAndRoute(site('J'), 'CH', 'RETURN', '40');
      const ch = { countryCode: 'CH', siteCode: null };
      const pick = (q: OfferQuote) =>
        q.warnings.filter((w) => w.includes('vyberte obsluhující provozovnu')).join(' ');
      expect(pick(await quote(offer(ch)))).not.toBe('');
      expect(pick(await quote(offer({ ...ch, transportJointEstimate: est })))).toBe('');
      expect(
        pick(
          await quote(
            offer({ ...ch, transportOutboundEstimate: est, transportReturnEstimate: est }),
          ),
        ),
      ).toBe('');
      const chOut = await quote(offer({ ...ch, transportOutboundEstimate: est }));
      expect(pick(chOut)).toContain('(směr zpět)');
      expect(back(chOut).source).toContain('vyberte obsluhující provozovnu');
    });
  },
);
