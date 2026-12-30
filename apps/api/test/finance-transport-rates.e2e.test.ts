import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  transportQuoteSchema,
  transportRateSchema,
  type TransportQuote,
  type TransportRate,
} from '@ayvo/types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generated/finance-prisma/client.js';
import { pragueDay } from '../src/finance/cost-rates.service.js';
import {
  createFinanceTestApp,
  financeOwnerDatabaseUrl,
  type FinanceTestApp,
} from './support/finance-app.js';
import { labelingKit } from './support/labeling-fixtures.js';
import { prepareInvitedUser, sessionCookie } from './support/sign-in.js';
import { hasDatabase } from './support/test-app.js';

/**
 * Finance → Dopravní sazby (ADR 0050 §5) on synthetic rates only: a domestic PPL route by crate,
 * a Swedish pallet by chargeable-kg bands and a different return tariff; the physical weight from
 * W1 (bottle reference × 40 + tare) apart from the chargeable kg; a missing rate, weight or band is
 * never 0. Nothing is sent to a carrier and no shipment changes.
 */
const R = '/api/admin/finance/transport-rates';
const today = pragueDay();
const shift = (days: number) => {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const version = (o: Record<string, unknown> = {}) => ({
  effectiveFrom: today,
  source: 'TEST',
  cratePrice: null,
  cratesPerPallet: null,
  palletTareKg: null,
  palletLengthMm: null,
  palletWidthMm: null,
  palletHeightMm: null,
  stackable: null,
  volumetricKgPerM3: null,
  minChargeableKg: null,
  chargeableStepKg: null,
  bands: [],
  surcharges: [],
  reason: 'syntetická sazba (test)',
  ...o,
});
const line = (o: Record<string, unknown>) => ({
  requestId: randomUUID(),
  carrier: 'PPL',
  service: 'PPL Parcel CZ Business',
  siteCode: 'CZ-PREROV-01',
  countryCode: 'CZ',
  postalFrom: null,
  postalTo: null,
  direction: 'OUTBOUND',
  model: 'PER_CRATE',
  palletUnit: null,
  ...o,
});
const swedishPalletVersion = version({
  cratesPerPallet: 12,
  palletTareKg: '25',
  minChargeableKg: '100',
  chargeableStepKg: '10',
  palletLengthMm: 1200,
  palletWidthMm: 800,
  palletHeightMm: 1800,
  stackable: false,
  bands: [
    { fromKg: '0', toKg: '300', price: '2500' },
    { fromKg: '300.001', toKg: '1000', price: '3400' },
  ],
  surcharges: [{ label: 'Palivo', kind: 'PERCENT', value: '18' }],
});

describe.skipIf(!hasDatabase)('Finance transport rates (synthetic)', () => {
  let f: FinanceTestApp;
  let product = '';
  let unweighed = '';
  const rates: Record<string, string> = {};
  const create = async (body: Record<string, unknown>) => {
    const res = await f.post(R).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return transportRateSchema.parse(res.body) as TransportRate;
  };
  const quote = async (body: Record<string, unknown>): Promise<TransportQuote> => {
    const res = await f.post(`${R}/quote`).send({ productCode: null, ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return transportQuoteSchema.parse(res.body);
  };

  beforeAll(async () => {
    f = await createFinanceTestApp();
    // W1 on a product with an active recipe and a crate type of 40.
    const kit = await labelingKit(f.core, { capacity: 40 });
    product = kit.productCode;
    const http = () => request(f.core.app.getHttpServer());
    const measured = {
      measuredOn: today,
      method: 'váha (test)',
      correctionOf: null,
      correctionReason: null,
    };
    await http()
      .post(`/api/admin/catalog/products/${product}/weights`)
      .send({
        requestId: randomUUID(),
        ...measured,
        recipeVersion: 1,
        massG: '352',
        bottlesWeighed: 10,
      })
      .expect(201);
    await http()
      .post(`/api/admin/catalog/crate-types/${kit.crateTypeCode}/tare`)
      .send({ requestId: randomUUID(), ...measured, massG: '1200', configuration: 'prázdná bedna' })
      .expect(201);
    await http()
      .post(`/api/admin/catalog/crate-types/${kit.crateTypeCode}/dimensions`)
      .send({
        requestId: randomUUID(),
        ...measured,
        subject: 'SHIPPING_PACKAGE',
        lengthMm: 600,
        widthMm: 400,
        heightMm: 300,
        extraPackaging: 'NONE',
        extraDescription: null,
        extraMassG: null,
        extraItemCode: null,
        extraInTare: null,
      })
      .expect(201);
    unweighed = (await labelingKit(f.core, { capacity: 40 })).productCode; // no W1 records
  });
  afterAll(async () => {
    await f?.close();
  });

  it('records lines: PPL CZ by crate, its separate return tariff, a Swedish pallet; Geis as a manual profile only', async () => {
    const out = await create(
      line({
        version: version({
          cratePrice: '189',
          surcharges: [
            { label: 'Palivo', kind: 'PERCENT', value: '10' },
            { label: 'Mýto', kind: 'PER_UNIT', value: '5' },
          ],
        }),
      }),
    );
    expect(out).toMatchObject({ direction: 'OUTBOUND', model: 'PER_CRATE' });
    expect(out.current).toMatchObject({ cratePrice: '189', source: 'TEST' });
    rates.cz = out.code;
    rates.czBack = (
      await create(line({ direction: 'RETURN', version: version({ cratePrice: '149' }) }))
    ).code;
    rates.se = (
      await create(
        line({
          service: 'PPL Connect Pallet SE',
          countryCode: 'SE',
          postalFrom: '10000',
          postalTo: '19999',
          model: 'PALLET_BAND',
          palletUnit: 'PER_PALLET',
          version: swedishPalletVersion,
        }),
      )
    ).code;
    const geis = await create(
      line({
        carrier: 'GEIS',
        service: 'Geis Parcel (ruční profil)',
        version: version({ cratePrice: '175' }),
      }),
    );
    expect(geis.carrier).toBe('GEIS');
    // Test files share the database (other files add rates too): this test's own four lines.
    const codes = ((await f.get(R)).body as { code: string }[]).map((r) => r.code);
    expect(codes).toEqual(expect.arrayContaining([rates.cz, rates.czBack, rates.se, geis.code]));
  });

  it('domestic PPL by crate with the W1 weight: one crate = one parcel; physical kg apart from the price', async () => {
    const r = await quote({ rateCode: rates.cz, crates: 3, productCode: product });
    // W1: 40 × 352 g + 1 200 g = 15 280 g per crate.
    expect(r).toMatchObject({
      status: 'OK',
      units: 3,
      crateGrossG: '15280',
      physicalKg: '45.84',
      chargeableKg: null,
      base: '567.00',
      total: '638.70', // + 10 % fuel 56.70 + toll 3 × 5
      source: 'TEST',
    });
  });

  it('the return uses its own tariff', async () => {
    expect(await quote({ rateCode: rates.czBack, crates: 2 })).toMatchObject({
      direction: 'RETURN',
      total: '298.00',
    });
  });

  it('Swedish pallet: 25 crates at a documented 12 per pallet = 3 pallets; physical vs chargeable kg; fuel %', async () => {
    const r = await quote({ rateCode: rates.se, crates: 25, productCode: product });
    // physical: 12 × 15.28 + 25 = 208.36 (twice), 15.28 + 25 = 40.28 → 457
    expect(r).toMatchObject({ units: 3, physicalKg: '457', chargeableBasis: 'TARIFF_RULE' });
    // chargeable: 210, 210, 100 (minimum) → 2 500 × 3; + 18 % fuel
    expect(r).toMatchObject({ chargeableKg: '520', base: '7500.00', total: '8850.00' });
    // A chargeable kg confirmed by the carrier's offer replaces the rule (labelled).
    const confirmed = await quote({
      rateCode: rates.se,
      crates: 25,
      productCode: product,
      confirmedChargeableKg: '320',
    });
    expect(confirmed).toMatchObject({ chargeableBasis: 'CONFIRMED', base: '10200.00' });
  });

  it('missing weight, missing rate and a future version: statuses, never 0', async () => {
    const noWeight = await quote({ rateCode: rates.se, crates: 2, productCode: unweighed });
    expect(noWeight).toMatchObject({ status: 'MISSING_WEIGHT', total: null, crateGrossG: null });
    // A line priced only from tomorrow: today it has no rate.
    const later = await create(
      line({
        service: 'PPL Parcel CZ Private',
        version: version({ cratePrice: '99', effectiveFrom: shift(1) }),
      }),
    );
    expect(later.current).toBeNull();
    expect(await quote({ rateCode: later.code, crates: 1 })).toMatchObject({
      status: 'MISSING_RATE',
      total: null,
    });
    // A new version of the domestic line from a later day: today's quote unchanged.
    const now = (await f.get(R)).body.find(
      (x: TransportRate) => x.code === rates.cz,
    ) as TransportRate;
    const next = await f.post(`${R}/${rates.cz}/versions`).send({
      requestId: randomUUID(),
      expectedRevision: now.history[0]!.revision,
      version: version({ cratePrice: '199', effectiveFrom: shift(30) }),
    });
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    expect((await quote({ rateCode: rates.cz, crates: 1 })).base).toBe('189.00');
    // A stale revision is refused.
    const stale = await f.post(`${R}/${rates.cz}/versions`).send({
      requestId: randomUUID(),
      expectedRevision: now.history[0]!.revision,
      version: version({ cratePrice: '205', effectiveFrom: shift(40) }),
    });
    expect([stale.status, stale.body.code]).toEqual([409, 'CONCURRENT_CHANGE']);
  });

  it('a return never uses W1 full crates: MISSING_WEIGHT without a documented weight; a confirmed kg prices it', async () => {
    const back = await create(
      line({
        service: 'PPL Connect Pallet SE (svoz)',
        countryCode: 'SE',
        direction: 'RETURN',
        model: 'PALLET_BAND',
        palletUnit: 'PER_PALLET',
        version: swedishPalletVersion,
      }),
    );
    expect(await quote({ rateCode: back.code, crates: 25, productCode: product })).toMatchObject({
      status: 'MISSING_WEIGHT',
      crateGrossG: null,
      physicalKg: null,
      total: null,
    });
    expect(
      await quote({
        rateCode: back.code,
        crates: 25,
        productCode: product,
        confirmedChargeableKg: '200',
      }),
    ).toMatchObject({ status: 'OK', chargeableBasis: 'CONFIRMED', physicalKg: null });
    // By crate: priced without a weight, the physical weight unknown.
    expect(await quote({ rateCode: rates.czBack, crates: 2, productCode: product })).toMatchObject({
      status: 'OK',
      physicalKg: null,
      total: '298.00',
    });
  });

  it('a price per shipment with chargeable-kg rules must state where they apply', async () => {
    const shipment = (scope: string | null) =>
      line({
        service: `PPL Pallet SE zásilka ${scope ?? 'bez rozsahu'}`,
        countryCode: 'SE',
        model: 'PALLET_BAND',
        palletUnit: 'PER_SHIPMENT',
        version: { ...swedishPalletVersion, chargeableRuleScope: scope },
      });
    const refused = await f.post(R).send(shipment(null));
    expect([refused.status, refused.body.code]).toEqual([422, 'TRANSPORT_RATE_INVALID']);
    const ok = await create(shipment('PER_PALLET'));
    expect(ok.current?.chargeableRuleScope).toBe('PER_PALLET');
    // 25 crates: per pallet 210, 210, 100 (minimum) = 520 → band 2 → 3 400 once, + 18 %
    expect(await quote({ rateCode: ok.code, crates: 25, productCode: product })).toMatchObject({
      chargeableKg: '520',
      base: '3400.00',
      total: '4012.00',
    });
  });

  it('a volumetric rule needs the whole pallet: a missing height is refused by the server and by the database', async () => {
    const pallet = (height: number | null) =>
      line({
        service: `PPL Pallet objem ${height ?? 'bez výšky'}`,
        countryCode: 'SE',
        model: 'PALLET_BAND',
        palletUnit: 'PER_PALLET',
        version: { ...swedishPalletVersion, volumetricKgPerM3: '250', palletHeightMm: height },
      });
    const refused = await f.post(R).send(pallet(null));
    expect([refused.status, refused.body.code]).toEqual([422, 'TRANSPORT_RATE_INVALID']);
    const ok = await create(pallet(1600));
    // 25 crates: 1.2 × 0.8 × 1.6 m × 250 = 384 → 390 (step) per pallet, all in band 2.
    expect(await quote({ rateCode: ok.code, crates: 25, productCode: product })).toMatchObject({
      status: 'OK',
      chargeableKg: '1170',
      base: '10200.00',
    });
    const owner = new PrismaClient({
      adapter: new PrismaPg({ connectionString: financeOwnerDatabaseUrl! }),
    });
    try {
      const rate = await f.prisma.transportRate.findUniqueOrThrow({ where: { code: ok.code } });
      // The owner role bypasses the service: the CHECK still refuses a volumetric rule without a height.
      await expect(
        owner.$executeRawUnsafe(
          `INSERT INTO finance.transport_rate_versions
             (revision, rate_id, effective_from, source, volumetric_kg_per_m3,
              pallet_length_mm, pallet_width_mm, reason, recorded_by, recorded_by_name, request_id)
           VALUES (999999, '${rate.id}', '2027-01-01', 'TEST', 250,
                   1200, 800, 'x', gen_random_uuid(), 'x', gen_random_uuid())`,
        ),
      ).rejects.toThrow(/volumetric_dims/);
    } finally {
      await owner.$disconnect();
    }
  });

  it('two new versions from the same revision at once: exactly one is recorded, the other CONCURRENT_CHANGE', async () => {
    const own = await create(
      line({ service: 'PPL souběh', version: version({ cratePrice: '100' }) }),
    );
    const send = (price: string) =>
      f.post(`${R}/${own.code}/versions`).send({
        requestId: randomUUID(),
        expectedRevision: own.history[0]!.revision,
        version: version({ cratePrice: price, effectiveFrom: shift(5) }),
      });
    const results = await Promise.all([send('110'), send('120')]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.code).toBe('CONCURRENT_CHANGE');
    const after = ((await f.get(R)).body as TransportRate[]).find((x) => x.code === own.code)!;
    expect(after.history).toHaveLength(2);
  });

  it('refuses inconsistent lines: a per-crate rate without its price, a pallet without bands, overlapping bands, half a zone', async () => {
    for (const [body, why] of [
      [line({ version: version() }), 'per crate without price'],
      [
        line({
          model: 'PALLET_BAND',
          palletUnit: 'PER_PALLET',
          version: version({ cratesPerPallet: 12 }),
        }),
        'no bands',
      ],
      [
        line({
          model: 'PALLET_BAND',
          palletUnit: 'PER_PALLET',
          version: version({
            cratesPerPallet: 12,
            bands: [
              { fromKg: '0', toKg: '300', price: '1' },
              { fromKg: '200', toKg: '500', price: '2' },
            ],
          }),
        }),
        'overlap',
      ],
      [line({ postalFrom: '10000', version: version({ cratePrice: '1' }) }), 'half a zone'],
      [
        line({ model: 'PALLET_BAND', palletUnit: null, version: swedishPalletVersion }),
        'no pallet unit',
      ],
    ] as const) {
      const res = await f.post(R).send(body);
      expect([res.status, res.body.code], why).toEqual([422, 'TRANSPORT_RATE_INVALID']);
    }
  });

  it('no shipment changes and the history is append-only in the database (also for the owner role)', async () => {
    const shipments = await f.core.prisma.shipment.count();
    await quote({ rateCode: rates.cz, crates: 5, productCode: product });
    expect(await f.core.prisma.shipment.count()).toBe(shipments);
    const owner = new PrismaClient({
      adapter: new PrismaPg({ connectionString: financeOwnerDatabaseUrl! }),
    });
    try {
      for (const t of [
        'transport_rates',
        'transport_rate_versions',
        'transport_rate_bands',
        'transport_rate_surcharges',
      ]) {
        await expect(owner.$executeRawUnsafe(`DELETE FROM finance.${t}`), t).rejects.toThrow();
        await expect(owner.$executeRawUnsafe(`TRUNCATE finance.${t} CASCADE`), t).rejects.toThrow();
      }
      await expect(
        owner.$executeRawUnsafe(`UPDATE finance.transport_rate_versions SET crate_price = 0`),
      ).rejects.toThrow();
    } finally {
      await owner.$disconnect();
    }
  });
});

describe.skipIf(!hasDatabase)('Finance transport rates: ADMIN only', () => {
  it('a non-ADMIN user is refused on list, create and quote', async () => {
    const real = await createFinanceTestApp({ core: { auth: 'real' } });
    try {
      const roleCode = `FTR_${randomUUID().slice(0, 8).toUpperCase()}`;
      await real.core.prisma.role.create({
        data: { code: roleCode, name: 'Jen čtení Financí (test)', description: 'test' },
      });
      await real.core.prisma.rolePermission.create({
        data: { roleCode, permissionCode: 'finance:billing_read' },
      });
      const user = await prepareInvitedUser(real.core, {
        email: `transport-${randomUUID()}@ayvo.test`,
        displayName: 'Jen čtení',
      });
      await real.core.prisma.userRole.create({
        data: { userId: user.id, roleCode, grantReason: 'test: no transport rates' },
      });
      const cookie = await sessionCookie(real.core, user.email);
      await real.get(R, cookie).expect(403);
      await real
        .post(R, cookie)
        .send(line({ version: version({ cratePrice: '1' }) }))
        .expect(403);
      await real
        .post(`${R}/quote`, cookie)
        .send({ rateCode: 'TR-000001', crates: 1, productCode: null })
        .expect(403);
    } finally {
      await real.close();
    }
  });
});
