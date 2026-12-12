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
  };
}
