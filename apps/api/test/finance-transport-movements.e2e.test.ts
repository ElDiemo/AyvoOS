import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import { operatingQuantities } from '../src/finance-contract/operating-quantities.js';
import { crateFactory, createHotel } from './support/order-fixtures.js';
import { pickUp, deliver, RETURN_ENV, returnsApi, shipCrates } from './support/return-fixtures.js';
import { createTestApp, type TestApp } from './support/test-app.js';

/**
 * The core's transport movements for Finance (ADR 0051): read only, from the order history, the
 * shipments and the return receipts. Orders shipped and delivered by the FAKE test carrier, a
 * return scanned through the API; synthetic hotels only.
 */
describe('Finance contract: transport movements of a month', () => {
  let t: TestApp;
  let factory: Awaited<ReturnType<typeof crateFactory>>;
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' })
    .format(new Date())
    .slice(0, 7);
  const movements = async (asOf = new Date()) =>
    (await operatingQuantities(t.prisma, month, asOf)).transport!;

  beforeAll(async () => {
    t = await createTestApp(RETURN_ENV);
    factory = await crateFactory(t, { capacity: 2 });
  });
  afterAll(async () => {
    testCarrierControl.reset();
    await t?.close();
  });

  it('OUTBOUND = parcels of a handed-over shipment; RETURN = crates scanned back; the zone is the order snapshot', async () => {
    testCarrierControl.reset();
    testCarrierControl.rules.parcelWeight = 'NOT_USED';
    const hotel = await createHotel(t, { name: `Hotel trasa ${randomUUID().slice(0, 4)}` });
    const crates = [await factory.make(), await factory.make()];
    const before = new Date();
    const shipped = await shipCrates(t, hotel.code, factory.kit.productCode, crates);
    // Labelled, not yet with the carrier: no movement.
    const ref = (
      await t.prisma.shipment.findUniqueOrThrow({
        where: { id: shipped.shipmentId },
        select: { code: true },
      })
    ).code;
    expect((await movements()).movements.filter((m) => m.ref === ref)).toEqual([]);

    await pickUp(t, shipped);
    await deliver(t, shipped);
    const out = (await movements()).movements.filter((m) => m.ref === ref);
    expect(out).toEqual([
      expect.objectContaining({
        direction: 'OUTBOUND',
        hotelId: hotel.id,
        hotelCode: hotel.code,
        siteCode: 'CZ-PREROV-01',
        countryCode: 'CZ',
        postalCode: '750 02',
        crates: 2,
      }),
    ]);
    // An answer as of before the hand-over never contains it (uuidv7 recording moment).
    expect((await movements(before)).movements.filter((m) => m.ref === ref)).toEqual([]);

    // The hotel moves afterwards: the movement keeps the order's address of that time.
    await t.prisma.$executeRaw`UPDATE "hotels" SET "postal_code" = '110 00', "city" = 'Praha'
      WHERE "id" = ${hotel.id}::uuid`;
    expect((await movements()).movements.find((m) => m.ref === ref)?.postalCode).toBe('750 02');

    // One crate comes back: a RETURN of 1 crate on that receipt, the same zone snapshot.
    const api = returnsApi(t);
    const receipt = await api.open(hotel.code);
    const scan = await api.scanCrate(receipt.code, crates[0]!.crateUrl);
    expect(scan.status, JSON.stringify(scan.body)).toBe(200);
    const back = (await movements()).movements.filter((m) => m.ref === receipt.code);
    expect(back).toEqual([
      expect.objectContaining({
        direction: 'RETURN',
        hotelId: hotel.id,
        siteCode: 'CZ-PREROV-01',
        countryCode: 'CZ',
        postalCode: '750 02',
        crates: 1,
      }),
    ]);
  });

  it('a core answer carries the transport section (never left out = "no transport")', async () => {
    const q = await operatingQuantities(t.prisma, '2020-01', new Date());
    expect(q.transport).toEqual({ movements: [], unattributedReturns: [] });
  });
});
