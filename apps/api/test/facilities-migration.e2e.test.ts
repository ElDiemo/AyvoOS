import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { adminDatabaseUrl, hasDatabase } from './support/test-app.js';

const apiRoot = resolve(import.meta.dirname, '..');
const prismaBin = resolve(apiRoot, 'node_modules/.bin/prisma');
const migrationsDir = resolve(apiRoot, 'prisma/migrations');
const ENUM = '20261220090000_facility_enum_values';
const TABLES = '20261220090100_facilities';
const SITE = '01990000-0000-7000-8000-000000000001';

function prisma(args: string[], url: string): number {
  try {
    execFileSync(prismaBin, args, {
      cwd: apiRoot,
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe',
    });
    return 0;
  } catch (error) {
    return (error as { status?: number }).status ?? 1;
  }
}

/**
 * The facilities migration (ADR 0053) is additive and leaves every hotel path as it is: the
 * definition of `hotels` (columns, constraints, indexes, triggers) and the counter 'hotel' are
 * byte-identical before and after it, and a hotel written exactly as the running image
 * (`92943596`, hotels.service.ts:254 — counter, operation request, direct insert) is still
 * created on the extended schema. A failure inside the file leaves nothing behind. The removal
 * detector counts every trace (types, facilities, audit, operations, grants), not FC alone.
 * Throw-away databases only.
 */
describe.skipIf(!hasDatabase)('the facilities migration (ADR 0053)', () => {
  const created: string[] = [];
  let admin: PrismaClient;
  let scratch: string;

  const client = (url: string) =>
    new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

  /** A new database migrated up to (excluding) `stop`, or fully without it. */
  async function database(stop?: string): Promise<string> {
    const name = `ayvo_facilities_${Math.random().toString(16).slice(2, 10)}`;
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    created.push(name);
    const url = Object.assign(new URL(adminDatabaseUrl!), { pathname: `/${name}` }).toString();
    if (!stop) {
      expect(prisma(['migrate', 'deploy'], url)).toBe(0);
      return url;
    }
    const all = (await readdir(migrationsDir, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    expect(all.indexOf(ENUM)).toBe(all.indexOf(TABLES) - 1);
    expect(all.at(-1)).toBe(TABLES);
    const partial = await mkdtemp(join(scratch, 'before-facilities-'));
    await cp(join(migrationsDir, 'migration_lock.toml'), join(partial, 'migration_lock.toml'));
    for (const m of all.slice(0, all.indexOf(stop)))
      await cp(join(migrationsDir, m), join(partial, m), { recursive: true });
    const config = join(partial, 'prisma.config.ts');
    await writeFile(
      config,
      `export default { schema: ${JSON.stringify(join(apiRoot, 'prisma/schema.prisma'))}, migrations: { path: ${JSON.stringify(partial)} }, datasource: { url: process.env.DATABASE_URL } };\n`,
    );
    expect(prisma(['migrate', 'deploy', '--config', config], url)).toBe(0);
    return url;
  }

  /** Everything that defines `hotels` and its numbering, as text. */
  async function hotelsDefinition(db: PrismaClient) {
    const [row] = await db.$queryRawUnsafe<{ d: string }[]>(`
      SELECT concat_ws(E'\\n',
        (SELECT string_agg(format('%s %s %s %s', column_name, data_type, is_nullable,
                                  coalesce(column_default, '')), E'\\n' ORDER BY ordinal_position)
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hotels'),
        (SELECT string_agg(conname || ' ' || pg_get_constraintdef(oid), E'\\n' ORDER BY conname)
           FROM pg_constraint WHERE conrelid = 'public.hotels'::regclass),
        (SELECT string_agg(indexdef, E'\\n' ORDER BY indexname)
           FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'hotels'),
        (SELECT coalesce(string_agg(tgname || ' ' || pg_get_triggerdef(oid), E'\\n' ORDER BY tgname), '')
           FROM pg_trigger WHERE tgrelid = 'public.hotels'::regclass AND NOT tgisinternal),
        (SELECT string_agg(conname || ' ' || pg_get_constraintdef(oid), E'\\n' ORDER BY conname)
           FROM pg_constraint WHERE confrelid = 'public.hotels'::regclass)
      ) AS d`);
    return row!.d;
  }

  /** The running image's hotel insert (hotels.service.ts:254 at 92943596), as SQL. */
  async function oldImageCreatesHotel(db: PrismaClient, userId: string) {
    return db.$transaction(async (tx) => {
      const requestId = randomUUID();
      await tx.$executeRaw`
        INSERT INTO "operation_requests" ("request_id", "kind", "payload_sha256")
        VALUES (${requestId}::uuid, 'HOTEL_CREATE'::"OperationKind", repeat('0', 64))`;
      const [counter] = await tx.$queryRaw<{ serial: bigint }[]>`
        UPDATE "code_counters" SET "last_value" = "last_value" + 1 WHERE "name" = 'hotel'
        RETURNING "last_value" AS serial`;
      const [row] = await tx.$queryRaw<{ code: string }[]>`
        INSERT INTO "hotels" ("serial", "code", "name", "address_line1", "address_line2",
          "postal_code", "city", "country_code", "contact_name", "contact_phone", "contact_email",
          "fulfillment_site_id", "created_by", "operation_request_id")
        VALUES (${counter!.serial}, ayvo_format_code('HT-', ${counter!.serial}), 'Hotel Starý obraz', 'Náměstí 1',
          NULL, '750 02', 'Přerov', 'CZ', 'Recepce', '+420 581 000 000', 'recepce@hotel.test',
          ${SITE}::uuid, ${userId}::uuid, ${requestId}::uuid)
        RETURNING "code"`;
      return row!.code;
    });
  }

  beforeAll(async () => {
    admin = client(adminDatabaseUrl!);
    scratch = await mkdtemp(join(tmpdir(), 'ayvo-facilities-migration-'));
  });
  afterAll(async () => {
    for (const name of created)
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin?.$disconnect();
    await rm(scratch, { recursive: true, force: true });
  });

  it('leaves hotels and HT numbering identical; the old image still creates hotels', async () => {
    const url = await database(ENUM);
    const db = client(url);
    try {
      const [user] = await db.$queryRaw<{ id: string }[]>`
        INSERT INTO "users" ("email", "display_name") VALUES ('old-image@ayvo.test', 'Starý obraz')
        RETURNING "id"`;
      const userId = user!.id;
      const before = await hotelsDefinition(db);
      expect(await oldImageCreatesHotel(db, userId)).toBe('HT-000001');

      expect(prisma(['migrate', 'deploy'], url)).toBe(0);

      expect(await hotelsDefinition(db)).toBe(before);
      // The old image's insert, on the extended schema, continues the same HT series.
      expect(await oldImageCreatesHotel(db, userId)).toBe('HT-000002');
      const counters = await db.$queryRaw<{ name: string; last_value: bigint }[]>`
        SELECT "name", "last_value" FROM "code_counters" WHERE "name" IN ('hotel', 'facility')
        ORDER BY "name"`;
      expect(counters).toEqual([
        { name: 'facility', last_value: 0n },
        { name: 'hotel', last_value: 2n },
      ]);
      const grants = await db.$queryRaw<{ role_code: string; permission_code: string }[]>`
        SELECT "role_code", "permission_code" FROM "role_permissions"
        WHERE "permission_code" LIKE 'facilities:%' ORDER BY "permission_code"`;
      expect(grants).toEqual([
        { role_code: 'ADMIN', permission_code: 'facilities:manage' },
        { role_code: 'ADMIN', permission_code: 'facilities:read' },
        { role_code: 'ADMIN', permission_code: 'facilities:types_manage' },
      ]);
    } finally {
      await db.$disconnect();
    }
  });

  it('a failure inside the file leaves no permission, grant, table, counter or trigger', async () => {
    const url = await database(TABLES);
    // A function of the same name makes a late statement fail: all before it must roll back.
    const db = client(url);
    try {
      await db.$executeRawUnsafe(
        `CREATE FUNCTION facility_types_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`,
      );
      expect(prisma(['migrate', 'deploy'], url)).not.toBe(0);
      const [state] = await db.$queryRaw<
        { permissions: number; grants: number; tables: number; counter: number }[]
      >`SELECT
          (SELECT count(*)::int FROM "permissions" WHERE "code" LIKE 'facilities:%') AS permissions,
          (SELECT count(*)::int FROM "role_permissions" WHERE "permission_code" LIKE 'facilities:%') AS grants,
          (SELECT count(*)::int FROM pg_tables WHERE schemaname = 'public'
             AND tablename IN ('facility_types', 'facility_type_status_changes', 'facilities')) AS tables,
          (SELECT count(*)::int FROM "code_counters" WHERE "name" = 'facility') AS counter`;
      expect(state).toEqual({ permissions: 0, grants: 0, tables: 0, counter: 0 });
    } finally {
      await db.$disconnect();
    }
  });

  it('the removal detector counts types, audit, operations and grants — zero FC is not enough', async () => {
    const url = await database();
    const db = client(url);
    try {
      const detector = async () =>
        (
          await db.$queryRawUnsafe<{ trace: string; n: number }[]>(
            `SELECT trace, n FROM (VALUES
               ('facilities', (SELECT count(*)::int FROM "facilities")),
               ('facility_types', (SELECT count(*)::int FROM "facility_types")),
               ('type_status_changes', (SELECT count(*)::int FROM "facility_type_status_changes")),
               ('audit', (SELECT count(*)::int FROM "audit_events" WHERE "type" IN
                  ('FACILITY_TYPE_CREATED', 'FACILITY_TYPE_STATUS_CHANGED', 'FACILITY_CREATED'))),
               ('operations', (SELECT count(*)::int FROM "operation_requests" WHERE "kind"::text IN
                  ('FACILITY_TYPE_CREATE', 'FACILITY_TYPE_STATUS', 'FACILITY_CREATE'))),
               ('grants_outside_admin', (SELECT count(*)::int FROM "role_permissions"
                  WHERE "permission_code" LIKE 'facilities:%' AND "role_code" <> 'ADMIN'))
             ) AS t(trace, n) WHERE n > 0 ORDER BY trace`,
          )
        ).map((r) => r.trace);
      expect(await detector()).toEqual([]);
      const [user] = await db.$queryRaw<{ id: string }[]>`
        INSERT INTO "users" ("email", "display_name") VALUES ('types@ayvo.test', 'Správce typů')
        RETURNING "id"`;
      const userId = user!.id;
      const requestId = randomUUID();
      await db.$transaction([
        db.$executeRaw`INSERT INTO "operation_requests" ("request_id", "kind", "payload_sha256")
          VALUES (${requestId}::uuid, 'FACILITY_TYPE_CREATE'::"OperationKind", repeat('0', 64))`,
        db.$executeRaw`INSERT INTO "facility_types" ("name", "created_by", "operation_request_id")
          VALUES ('Škola', ${userId}::uuid, ${requestId}::uuid)`,
      ]);
      // No facility at all, yet a type and its operation exist: removal is refused.
      expect(await detector()).toEqual(['facility_types', 'operations']);
    } finally {
      await db.$disconnect();
    }
  });

  it("the old image's site deactivation finds no blocker, yet a facility's site stays active (DB)", async () => {
    // Codex P1 (2026-12-20): 3a510239 has no FACILITIES_SERVED. Its deactivation
    // (sites.service.ts `deactivate` + `deactivationBlockers`) checks only stock, the last
    // active site and the registered hotels / open orders / parcels in transit, then runs
    // UPDATE sites SET active = false. Reproduced here as SQL on the extended schema.
    const url = await database();
    const db = client(url);
    try {
      const [user] = await db.$queryRaw<{ id: string }[]>`
        INSERT INTO "users" ("email", "display_name") VALUES ('sites@ayvo.test', 'Provozovny')
        RETURNING "id"`;
      const userId = user!.id;
      const site = async (code: string) =>
        (
          await db.$queryRaw<{ id: string }[]>`
            INSERT INTO "sites" ("code", "name", "country_code", "time_zone", "default_locale",
              "default_currency", "capabilities")
            VALUES (${code}, ${code}, 'CZ', 'Europe/Prague', 'cs-CZ', 'CZK',
              ARRAY['WAREHOUSE']::"SiteCapability"[])
            RETURNING "id"`
        )[0]!.id;
      const served = await site('CZ-FAC-01'); // serves only a facility: no HT, stock or orders
      const empty = await site('CZ-EMPTY-01'); // serves nothing (control)
      const typeOp = randomUUID();
      const facilityOp = randomUUID();
      await db.$transaction([
        db.$executeRaw`INSERT INTO "operation_requests" ("request_id", "kind", "payload_sha256")
          VALUES (${typeOp}::uuid, 'FACILITY_TYPE_CREATE'::"OperationKind", repeat('0', 64)),
                 (${facilityOp}::uuid, 'FACILITY_CREATE'::"OperationKind", repeat('1', 64))`,
        db.$executeRaw`INSERT INTO "facility_types" ("name", "created_by", "operation_request_id")
          VALUES ('Škola', ${userId}::uuid, ${typeOp}::uuid)`,
        db.$executeRaw`UPDATE "code_counters" SET "last_value" = 1 WHERE "name" = 'facility'`,
        db.$executeRaw`INSERT INTO "facilities" ("serial", "code", "facility_type_id", "name",
            "address_line1", "postal_code", "city", "country_code", "fulfillment_site_id",
            "created_by", "operation_request_id")
          SELECT 1, 'FC-000001', "id", 'ZŠ Důkaz', 'Školní 1', '750 02', 'Přerov', 'CZ',
            ${served}::uuid, ${userId}::uuid, ${facilityOp}::uuid FROM "facility_types"`,
      ]);
      /** Every blocker the old image knows, for one site (0 = it would deactivate). */
      const oldBlockers = async (siteId: string) =>
        (
          await db.$queryRaw<{ n: number }[]>`
            SELECT (
              (SELECT count(*) FROM "inventory_balances" b JOIN "inventory_locations" l
                 ON l."id" = b."location_id" WHERE l."site_id" = ${siteId}::uuid AND b."on_hand" > 0)
              + (CASE WHEN (SELECT count(*) FROM "sites" WHERE "active" AND "id" <> ${siteId}::uuid) = 0
                      THEN 1 ELSE 0 END)
              + (SELECT count(*) FROM "hotels" WHERE "fulfillment_site_id" = ${siteId}::uuid)
              + (SELECT count(*) FROM "orders" WHERE "site_id" = ${siteId}::uuid
                   AND "status"::text IN ('OPEN', 'READY_TO_DISPATCH', 'READY_FOR_PICKUP', 'HANDED_TO_CARRIER'))
            )::int AS n`
        )[0]!.n;
      const oldDeactivate = (siteId: string) =>
        db.$executeRaw`UPDATE "sites" SET "active" = false, "deactivated_at" = now(),
          "updated_by" = ${userId}::uuid, "updated_at" = now() WHERE "id" = ${siteId}::uuid`;

      expect(await oldBlockers(served)).toBe(0); // the old image would go ahead…
      await expect(oldDeactivate(served)).rejects.toThrow(/serves facilities/); // …the DB refuses
      expect(
        (
          await db.$queryRaw<{ active: boolean }[]>`
          SELECT "active" FROM "sites" WHERE "id" = ${served}::uuid`
        )[0]!.active,
      ).toBe(true);
      // A site without facilities is deactivated exactly as before.
      expect(await oldBlockers(empty)).toBe(0);
      expect(await oldDeactivate(empty)).toBe(1);
    } finally {
      await db.$disconnect();
    }
  });
});
