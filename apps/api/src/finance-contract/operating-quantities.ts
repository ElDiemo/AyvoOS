import type { FinanceOperatingQuantities } from '@ayvo/types';
import type { Prisma } from '../generated/prisma/client.js';

/** Exact factors to litres; any other volume unit is never converted (doc 018). */
const LITRE_UNITS = ['ml', 'l'];

/**
 * The operating quantities the core measured in one month (Europe/Prague days) — a read model for
 * Finance's result (ADR 0050), like the portal's ESG read model: it reads the append-only ledger
 * and the bottle events, never writes, never prices.
 * - fill: FILL entries in litres (ml / l only) of FILLED events, per product of the event's cycle;
 * - components: LABEL_APPLICATION and FILL entries in a COUNT unit, per item (no bulk liquid);
 * - processing: FILLED (filling), REUSE_READY (washing), LABEL_APPLIED (labelling) events.
 * A ledger entry counts by its own `occurred_at`; consumption is the negated delta, so a positive
 * correction entry reduces it (never hidden). Only entries and events recorded by `asOf` count, so
 * an earlier answer is reproduced exactly (a later entry — also a correction dated in the month —
 * never changes it).
 */
export async function operatingQuantities(
  db: Prisma.TransactionClient,
  month: string,
  asOf: Date,
): Promise<FinanceOperatingQuantities> {
  const [b] = await db.$queryRaw<{ start: Date; end: Date }[]>`
    SELECT ((${month} || '-01')::date::timestamp AT TIME ZONE 'Europe/Prague') AS "start",
           (((${month} || '-01')::date + interval '1 month')::timestamp AT TIME ZONE 'Europe/Prague') AS "end"`;
  const { start, end } = b!;
  const fill = await db.$queryRaw<
    { day: Date; product_code: string; product_name: string; litres: string }[]
  >`
    SELECT (m."occurred_at" AT TIME ZONE 'Europe/Prague')::date AS "day",
           p."code" AS "product_code", p."name" AS "product_name",
           sum(-m."quantity_delta" * CASE u."code" WHEN 'ml' THEN 0.001 ELSE 1 END)::text AS "litres"
      FROM "inventory_movements" m
      JOIN "inventory_units" u ON u."id" = m."unit_id" AND u."code" = ANY(${LITRE_UNITS}::text[])
      JOIN "bottle_events" e ON e."id" = m."bottle_event_id" AND e."type" = 'FILLED'
      JOIN "crate_cycles" c ON c."id" = e."crate_cycle_id"
      JOIN "products" p ON p."id" = c."product_id"
     WHERE m."type" = 'FILL' AND m."occurred_at" >= ${start} AND m."occurred_at" < ${end}
       AND m."recorded_at" <= ${asOf}
     GROUP BY 1, 2, 3
     ORDER BY 1, 2`;
  const components = await db.$queryRaw<
    { day: Date; item_code: string; item_name: string; unit: string; quantity: string }[]
  >`
    SELECT (m."occurred_at" AT TIME ZONE 'Europe/Prague')::date AS "day",
           i."code" AS "item_code", i."name" AS "item_name", u."code" AS "unit",
           sum(-m."quantity_delta")::text AS "quantity"
      FROM "inventory_movements" m
      JOIN "inventory_units" u ON u."id" = m."unit_id" AND u."dimension" = 'COUNT'
      JOIN "inventory_items" i ON i."id" = m."item_id" AND i."kind" <> 'BULK_LIQUID'
     WHERE m."type" IN ('LABEL_APPLICATION', 'FILL')
       AND m."occurred_at" >= ${start} AND m."occurred_at" < ${end}
       AND m."recorded_at" <= ${asOf}
     GROUP BY 1, 2, 3, 4
     ORDER BY 1, 2`;
  const processing = await db.$queryRaw<{ day: Date; type: string; count: number }[]>`
    SELECT (e."occurred_at" AT TIME ZONE 'Europe/Prague')::date AS "day", e."type"::text AS "type",
           count(*)::int AS "count"
      FROM "bottle_events" e
     WHERE e."type" IN ('FILLED', 'REUSE_READY', 'LABEL_APPLIED')
       AND e."occurred_at" >= ${start} AND e."occurred_at" < ${end}
       AND e."recorded_at" <= ${asOf}
     GROUP BY 1, 2
     ORDER BY 1, 2`;
  const transport = await transportMovements(db, start, end, asOf);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const STEP = { FILLED: 'FILLING', REUSE_READY: 'WASHING', LABEL_APPLIED: 'LABELLING' } as const;
  return {
    month,
    fill: fill.map((r) => ({
      day: iso(r.day),
      productCode: r.product_code,
      productName: r.product_name,
      litres: r.litres,
    })),
    components: components.map((r) => ({
      day: iso(r.day),
      itemCode: r.item_code,
      itemName: r.item_name,
      unit: r.unit,
      quantity: r.quantity,
    })),
    processing: processing.map((r) => ({
      day: iso(r.day),
      step: STEP[r.type as keyof typeof STEP],
      count: r.count,
    })),
    transport,
  };
}

type Movement = {
  day: Date;
  ref: string;
  hotel_id: string;
  hotel_code: string;
  site_code: string;
  country_code: string;
  postal_code: string;
  crates: number;
};

/**
 * Transport movements of the month (ADR 0051) — quantities only, read from the order history,
 * shipments and return receipts; never a price, never a write.
 * - OUTBOUND: parcels of a shipment not cancelled by asOf, on the day of the order's first
 *   HANDED_TO_CARRIER event recorded by asOf. order_events has no recorded_at column: its uuidv7
 *   id carries the insertion moment, so a carrier event written later with an earlier carrier time
 *   never changes an earlier answer.
 * - RETURN: CRATE lines completing a delivered allocation, on their scan day (scanned_at is the
 *   recording moment); the zone is the delivered order's address snapshot.
 * - Anything else returned (a box without a QR, a crate without an allocation) is counted apart.
 */
async function transportMovements(
  db: Prisma.TransactionClient,
  start: Date,
  end: Date,
  asOf: Date,
): Promise<NonNullable<FinanceOperatingQuantities['transport']>> {
  const outbound = await db.$queryRaw<Movement[]>`
    SELECT (h."occurred_at" AT TIME ZONE 'Europe/Prague')::date AS "day", s."code" AS "ref",
           o."hotel_id"::text AS "hotel_id", ho."code" AS "hotel_code", st."code" AS "site_code",
           o."country_code"::text AS "country_code", o."postal_code" AS "postal_code",
           count(p."id")::int AS "crates"
      FROM "shipments" s
      JOIN "orders" o ON o."id" = s."order_id"
      JOIN "hotels" ho ON ho."id" = o."hotel_id"
      JOIN "sites" st ON st."id" = s."site_id"
      JOIN LATERAL (
        SELECT e."occurred_at" FROM "order_events" e
         WHERE e."order_id" = o."id" AND e."type" = 'HANDED_TO_CARRIER'
           AND uuid_extract_timestamp(e."id") <= ${asOf}
         ORDER BY e."occurred_at" LIMIT 1) h ON true
      JOIN "shipment_parcels" p ON p."shipment_id" = s."id"
     WHERE h."occurred_at" >= ${start} AND h."occurred_at" < ${end}
       AND (s."cancelled_at" IS NULL OR s."cancelled_at" > ${asOf})
     GROUP BY 1, 2, 3, 4, 5, 6, 7
     ORDER BY 1, 2`;
  const returns = await db.$queryRaw<Movement[]>`
    SELECT (l."scanned_at" AT TIME ZONE 'Europe/Prague')::date AS "day", r."code" AS "ref",
           o."hotel_id"::text AS "hotel_id", ho."code" AS "hotel_code", st."code" AS "site_code",
           o."country_code"::text AS "country_code", o."postal_code" AS "postal_code",
           count(*)::int AS "crates"
      FROM "return_receipt_lines" l
      JOIN "return_receipts" r ON r."id" = l."receipt_id"
      JOIN "sites" st ON st."id" = r."site_id"
      JOIN "order_crate_allocations" a ON a."id" = l."allocation_id"
      JOIN "orders" o ON o."id" = a."order_id"
      JOIN "hotels" ho ON ho."id" = o."hotel_id"
     WHERE l."kind" = 'CRATE' AND l."scanned_at" >= ${start} AND l."scanned_at" < ${end}
       AND l."scanned_at" <= ${asOf}
     GROUP BY 1, 2, 3, 4, 5, 6, 7
     ORDER BY 1, 2`;
  const other = await db.$queryRaw<
    {
      day: Date;
      ref: string;
      site_code: string;
      hotel_id: string | null;
      kind: string;
      count: number;
    }[]
  >`
    SELECT (l."scanned_at" AT TIME ZONE 'Europe/Prague')::date AS "day", r."code" AS "ref",
           st."code" AS "site_code", r."hotel_id"::text AS "hotel_id",
           CASE WHEN l."kind" = 'CONTAINER' THEN 'CONTAINER' ELSE 'CRATE_WITHOUT_ORDER' END AS "kind",
           count(*)::int AS "count"
      FROM "return_receipt_lines" l
      JOIN "return_receipts" r ON r."id" = l."receipt_id"
      JOIN "sites" st ON st."id" = r."site_id"
     WHERE (l."kind" = 'CONTAINER' OR (l."kind" = 'CRATE' AND l."allocation_id" IS NULL))
       AND l."scanned_at" >= ${start} AND l."scanned_at" < ${end} AND l."scanned_at" <= ${asOf}
     GROUP BY 1, 2, 3, 4, 5
     ORDER BY 1, 2`;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const movement = (direction: 'OUTBOUND' | 'RETURN') => (m: Movement) => ({
    direction,
    day: iso(m.day),
    ref: m.ref,
    hotelId: m.hotel_id,
    hotelCode: m.hotel_code,
    siteCode: m.site_code,
    countryCode: m.country_code,
    postalCode: m.postal_code,
    crates: m.crates,
  });
  return {
    movements: [...outbound.map(movement('OUTBOUND')), ...returns.map(movement('RETURN'))],
    unattributedReturns: other.map((u) => ({
      day: iso(u.day),
      ref: u.ref,
      siteCode: u.site_code,
      hotelId: u.hotel_id,
      kind: u.kind as 'CONTAINER' | 'CRATE_WITHOUT_ORDER',
      count: u.count,
    })),
  };
}
