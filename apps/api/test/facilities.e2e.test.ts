import { randomUUID } from 'node:crypto';
import type {
  AdminUserDetail,
  CreateFacilityRequest,
  FacilityDetail,
  FacilitySummary,
  FacilityType,
  HotelDetail,
  HotelSummary,
} from '@ayvo/types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hotelBody } from './support/order-fixtures.js';
import { INITIAL_SITE_ID, prepareInvitedUser, sessionCookie } from './support/sign-in.js';
import { createTestApp, hasDatabase, type TestApp } from './support/test-app.js';

/**
 * Zákazníci beside hotels (ADR 0053) through REAL sign-in: own FC numbering next to HT (the same
 * number on both is two different places), concurrent creation, separate permissions (a holder of
 * one never reaches the other kind), an active type selectable before its first facility, an
 * inactive type kept in history but refusing new facilities (also the DB), and no payer, role or
 * portal access created. Fictional data only.
 */
describe.skipIf(!hasDatabase)('facilities and facility types (real sign-in)', () => {
  let ra: TestApp;
  let admin: string;
  let adminId: string;
  const tag = randomUUID().slice(0, 6);
  const http = () => request(ra.app.getHttpServer());
  const as = (cookie: string) => ({
    get: (path: string) => http().get(path).set('Cookie', cookie),
    post: (path: string, body: object = {}) => http().post(path).set('Cookie', cookie).send(body),
  });

  async function role(permissions: string[]) {
    const code = `FAC_${randomUUID().slice(0, 6).toUpperCase()}`;
    await as(admin)
      .post('/api/admin/identity/roles', {
        code,
        name: `Zákazníci ${code}`,
        description: '',
        permissions,
        reason: 'facilities access test',
      })
      .expect(201);
    return code;
  }
  async function user(roles: string[]) {
    const res = await as(admin).post('/api/admin/identity/users', {
      email: `facility-${randomUUID().slice(0, 8)}@ayvo.test`,
      displayName: `Uživatel ${randomUUID().slice(0, 4)}`,
      roles,
      siteIds: [INITIAL_SITE_ID],
      warehouseCodes: [],
      reason: 'facilities access test',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const cookie = await sessionCookie(ra, (res.body as AdminUserDetail).email);
    await as(cookie).post('/api/auth/active-site', { siteId: INITIAL_SITE_ID }).expect(200);
    return cookie;
  }
  async function type(name: string, unit: string | null = null) {
    const res = await as(admin).post('/api/admin/facility-types', {
      requestId: randomUUID(),
      name,
      defaultCapacityUnit: unit,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as FacilityType;
  }
  const facilityBody = (
    facilityTypeId: string,
    overrides: Partial<CreateFacilityRequest> = {},
  ): CreateFacilityRequest => ({
    requestId: randomUUID(),
    facilityTypeId,
    name: `Zařízení ${randomUUID().slice(0, 6)}`,
    addressLine1: 'Školní 1',
    addressLine2: null,
    postalCode: '750 02',
    city: 'Přerov',
    countryCode: 'CZ',
    fulfillmentSiteId: INITIAL_SITE_ID,
    capacity: 120,
    capacityUnit: 'BED',
    ...overrides,
  });
  async function facility(typeId: string, overrides: Partial<CreateFacilityRequest> = {}) {
    const res = await as(admin).post('/api/admin/facilities', facilityBody(typeId, overrides));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as FacilityDetail;
  }
  async function hotel() {
    const res = await as(admin).post('/api/admin/hotels', hotelBody());
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as HotelDetail;
  }
  const serialOf = (code: string) => BigInt(code.replace(/^\D+-/, ''));

  beforeAll(async () => {
    ra = await createTestApp({}, {}, { auth: 'real' });
    const u = await prepareInvitedUser(ra, {
      email: `facility-admin-${tag}@ayvo.test`,
      displayName: 'Facility Admin',
    });
    adminId = u.id;
    await ra.prisma.userRole.create({
      data: { userId: u.id, roleCode: 'ADMIN', grantReason: 'test administrator' },
    });
    admin = await sessionCookie(ra, u.email);
    await as(admin).post('/api/auth/active-site', { siteId: INITIAL_SITE_ID }).expect(200);
  });
  afterAll(async () => {
    await ra?.prisma.userRole.updateMany({
      where: { userId: adminId, roleCode: 'ADMIN', revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: 'end of test' },
    });
    await ra?.close();
  });

  it('only ADMIN holds the new permissions among system roles', async () => {
    const holders = await ra.prisma.rolePermission.findMany({
      where: { permissionCode: { startsWith: 'facilities:' }, role: { isSystem: true } },
      select: { roleCode: true, permissionCode: true },
      orderBy: { permissionCode: 'asc' },
    });
    expect(holders).toEqual([
      { roleCode: 'ADMIN', permissionCode: 'facilities:manage' },
      { roleCode: 'ADMIN', permissionCode: 'facilities:read' },
      { roleCode: 'ADMIN', permissionCode: 'facilities:types_manage' },
    ]);
  });

  it('a new active type is selectable before it has any facility; Hotel is never a type', async () => {
    const school = await type(`Škola ${tag}`, 'BED');
    expect(school).toMatchObject({ active: true, defaultCapacityUnit: 'BED' });
    const active = (await as(admin).get('/api/admin/facility-types/active').expect(200))
      .body as FacilityType[];
    expect(active.map((t) => t.id)).toContain(school.id);
    expect(await ra.prisma.facility.count({ where: { facilityTypeId: school.id } })).toBe(0);

    for (const name of ['Hotel', ' hotel ']) {
      const res = await as(admin).post('/api/admin/facility-types', {
        requestId: randomUUID(),
        name,
        defaultCapacityUnit: null,
      });
      expect(res.status).toBe(400);
    }
    // The same name in another case is the same type.
    const dup = await as(admin).post('/api/admin/facility-types', {
      requestId: randomUUID(),
      name: `ŠKOLA ${tag.toUpperCase()}`,
      defaultCapacityUnit: null,
    });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('FACILITY_TYPE_NAME_TAKEN');
  });

  it('the first facility gets FC, is audited and creates no payer, role or portal access', async () => {
    const t = await type(`Domov ${tag}`, 'BED');
    const before = {
      users: await ra.prisma.user.count(),
      roles: await ra.prisma.userRole.count(),
      grants: await ra.prisma.portalGrant.count(),
      hotels: await ra.prisma.hotel.count(),
    };
    const f = await facility(t.id, { capacity: 40, capacityUnit: 'ROOM' });
    expect(f.code).toMatch(/^FC-\d{6,}$/);
    expect(f).toMatchObject({
      type: { id: t.id, active: true },
      capacity: 40,
      capacityUnit: 'ROOM',
      fulfillmentSite: { code: expect.any(String) },
    });
    expect({
      users: await ra.prisma.user.count(),
      roles: await ra.prisma.userRole.count(),
      grants: await ra.prisma.portalGrant.count(),
      hotels: await ra.prisma.hotel.count(),
    }).toEqual(before);
    const audit = await ra.prisma.auditEvent.findMany({
      where: { type: 'FACILITY_CREATED', payload: { path: ['facility'], equals: f.code } },
    });
    expect(audit).toHaveLength(1);
    // Only rooms or beds (owner 2026-12-20): any other unit is refused.
    const other = await as(admin).post(
      '/api/admin/facilities',
      facilityBody(t.id, { capacity: 10, capacityUnit: 'STUDENT' as 'BED' }),
    );
    expect(other.status).toBe(400);
    // Capacity and its unit go together.
    const half = await as(admin).post(
      '/api/admin/facilities',
      facilityBody(t.id, { capacity: 10, capacityUnit: null }),
    );
    expect(half.status).toBe(400);
    // Replaying the same request returns the same facility, never a second one.
    const body = facilityBody(t.id);
    const a = await as(admin).post('/api/admin/facilities', body).expect(201);
    const b = await as(admin).post('/api/admin/facilities', body).expect(201);
    expect((b.body as FacilityDetail).code).toBe((a.body as FacilityDetail).code);
  });

  it('HT and FC with the same number are two places; each route takes only its own prefix', async () => {
    const t = await type(`Wellness ${tag}`);
    // Bring both series to the same next number (the shared test database has other hotels).
    let next = (
      await ra.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT "last_value" + 1 AS n FROM "code_counters" WHERE "name" = 'facility'`
    )[0]!.n;
    let h = await hotel();
    while (serialOf(h.code) < next) h = await hotel();
    while (next < serialOf(h.code)) next = serialOf((await facility(t.id)).code) + 1n;
    const f = await facility(t.id, { name: `Wellness stejné číslo ${tag}` });
    expect(serialOf(f.code)).toBe(serialOf(h.code));
    const digits = f.code.slice(3);
    expect(f.code).toBe(`FC-${digits}`);
    expect(h.code).toBe(`HT-${digits}`);

    expect((await as(admin).get(`/api/admin/hotels/HT-${digits}`).expect(200)).body.name).toBe(
      h.name,
    );
    expect((await as(admin).get(`/api/admin/facilities/FC-${digits}`).expect(200)).body.name).toBe(
      f.name,
    );
    await as(admin).get(`/api/admin/hotels/FC-${digits}`).expect(400);
    await as(admin).get(`/api/admin/facilities/HT-${digits}`).expect(400);
    // A bare number is ambiguous: refused on the facility route.
    await as(admin).get(`/api/admin/facilities/${digits}`).expect(400);

    const hotels = (await as(admin).get('/api/admin/hotels').expect(200)).body as HotelSummary[];
    const facilities = (await as(admin).get('/api/admin/facilities').expect(200))
      .body as FacilitySummary[];
    expect(hotels.some((x) => x.code.startsWith('FC-'))).toBe(false);
    expect(facilities.some((x) => x.code.startsWith('HT-'))).toBe(false);
    // The DB refuses an FC row with a code that is not its serial (or an HT code).
    await expect(
      ra.prisma.$executeRaw`UPDATE "facilities" SET "code" = ${h.code} WHERE "code" = ${f.code}`,
    ).rejects.toThrow();
  });

  it('concurrent facilities and hotels get distinct, gapless numbers of their own series', async () => {
    const t = await type(`Kancelář ${tag}`, null);
    const results = await Promise.all([
      ...Array.from({ length: 6 }, () =>
        as(admin).post('/api/admin/facilities', facilityBody(t.id, { capacityUnit: 'ROOM' })),
      ),
      ...Array.from({ length: 3 }, () => as(admin).post('/api/admin/hotels', hotelBody())),
    ]);
    for (const r of results) expect(r.status, JSON.stringify(r.body)).toBe(201);
    const fc = results.slice(0, 6).map((r) => serialOf((r.body as FacilityDetail).code));
    const ht = results.slice(6).map((r) => serialOf((r.body as HotelDetail).code));
    const sorted = [...fc].sort((a, b) => (a < b ? -1 : 1));
    expect(new Set(fc).size).toBe(6);
    expect(sorted.at(-1)! - sorted[0]!).toBe(5n); // gapless within the burst
    expect(new Set(ht).size).toBe(3);
    expect(results.slice(0, 6).every((r) => r.body.code.startsWith('FC-'))).toBe(true);
    expect(results.slice(6).every((r) => r.body.code.startsWith('HT-'))).toBe(true);
  });

  it('an inactive type keeps its facilities in history and refuses new ones (also the DB)', async () => {
    const t = await type(`Kolej ${tag}`, 'BED');
    const kept = await facility(t.id, { capacityUnit: 'BED' });
    const off = await as(admin)
      .post(`/api/admin/facility-types/${t.id}/status`, {
        requestId: randomUUID(),
        active: false,
        reason: 'segment paused',
      })
      .expect(200);
    expect((off.body as FacilityType).active).toBe(false);

    const active = (await as(admin).get('/api/admin/facility-types/active').expect(200))
      .body as FacilityType[];
    expect(active.some((x) => x.id === t.id)).toBe(false);
    const refused = await as(admin).post('/api/admin/facilities', facilityBody(t.id));
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('FACILITY_TYPE_INACTIVE');

    // The existing facility still shows its own type, marked inactive — never a hotel.
    const detail = (await as(admin).get(`/api/admin/facilities/${kept.code}`).expect(200))
      .body as FacilityDetail;
    expect(detail.type).toEqual({ id: t.id, name: t.name, active: false });
    const all = (await as(admin).get('/api/admin/facility-types').expect(200))
      .body as FacilityType[];
    expect(all.find((x) => x.id === t.id)?.active).toBe(false);

    // The database refuses it as well, and refuses rewriting or deleting history.
    const [owner] = await ra.prisma.$queryRaw<{ id: string }[]>`
      SELECT "created_by" AS id FROM "facilities" WHERE "code" = ${kept.code}`;
    const opId = randomUUID();
    await expect(
      ra.prisma.$transaction([
        ra.prisma
          .$executeRaw`INSERT INTO "operation_requests" ("request_id", "kind", "payload_sha256")
          VALUES (${opId}::uuid, 'FACILITY_CREATE'::"OperationKind", repeat('0', 64))`,
        ra.prisma
          .$executeRaw`INSERT INTO "facilities" ("serial", "code", "facility_type_id", "name",
            "address_line1", "postal_code", "city", "country_code", "fulfillment_site_id",
            "created_by", "operation_request_id")
          VALUES (999999990, 'FC-999999990', ${t.id}::uuid, 'Přímý zápis', 'Ulice 1', '750 02',
            'Přerov', 'CZ', ${INITIAL_SITE_ID}::uuid, ${owner!.id}::uuid, ${opId}::uuid)`,
      ]),
    ).rejects.toThrow(/active facility type/);
    await expect(
      ra.prisma.$executeRaw`UPDATE "facility_types" SET "active" = true WHERE "id" = ${t.id}::uuid`,
    ).rejects.toThrow(/never deleted or rewritten/);
    await expect(
      ra.prisma.$executeRaw`DELETE FROM "facility_types" WHERE "id" = ${t.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      ra.prisma.$executeRaw`DELETE FROM "facilities" WHERE "code" = ${kept.code}`,
    ).rejects.toThrow();

    // Reactivated by a recorded change, it takes new facilities again.
    await as(admin)
      .post(`/api/admin/facility-types/${t.id}/status`, {
        requestId: randomUUID(),
        active: true,
        reason: 'segment resumed',
      })
      .expect(200);
    await facility(t.id, { capacityUnit: 'BED' });
    expect(
      await ra.prisma.facilityTypeStatusChange.count({ where: { facilityTypeId: t.id } }),
    ).toBe(2);
  });

  it('a deactivation racing a creation never leaves a facility created on an inactive type', async () => {
    const t = await type(`Závod ${tag}`);
    const [created, deactivated] = await Promise.all([
      as(admin).post('/api/admin/facilities', facilityBody(t.id)),
      as(admin).post(`/api/admin/facility-types/${t.id}/status`, {
        requestId: randomUUID(),
        active: false,
        reason: 'race',
      }),
    ]);
    expect(deactivated.status).toBe(200);
    expect([201, 422]).toContain(created.status);
    if (created.status === 201) {
      // Committed before the deactivation took the type's row.
      const [row] = await ra.prisma.$queryRaw<{ ok: boolean }[]>`
        SELECT f."created_at" <= s."recorded_at" AS ok
        FROM "facilities" f JOIN "facility_type_status_changes" s
          ON s."facility_type_id" = f."facility_type_id"
        WHERE f."code" = ${(created.body as FacilityDetail).code}`;
      expect(row!.ok).toBe(true);
    }
  });

  it('separate permissions: one kind never reaches the other', async () => {
    const readFacilities = await user([await role(['facilities:read'])]);
    const readHotels = await user([await role(['hotels:read'])]);
    const manageOnly = await user([await role(['facilities:manage'])]);

    await as(readFacilities).get('/api/admin/facilities').expect(200);
    await as(readFacilities).get('/api/admin/facility-types/active').expect(200);
    await as(readFacilities).get('/api/admin/hotels').expect(403);
    await as(readFacilities).get('/api/admin/facility-types').expect(403);
    await as(readFacilities).get('/api/admin/facilities/fulfillment-sites').expect(403);
    const t = (await as(admin).get('/api/admin/facility-types/active').expect(200))
      .body as FacilityType[];
    await as(readFacilities).post('/api/admin/facilities', facilityBody(t[0]!.id)).expect(403);

    await as(readHotels).get('/api/admin/hotels').expect(200);
    await as(readHotels).get('/api/admin/facilities').expect(403);
    await as(readHotels).get('/api/admin/facility-types/active').expect(403);

    // manage without read: 403 on every basis of a new facility and on the write itself, and
    // nothing is written; read + manage creates. No permission is ever added implicitly.
    const before = await ra.prisma.facility.count();
    await as(manageOnly).get('/api/admin/facility-types/active').expect(403);
    await as(manageOnly).get('/api/admin/facilities').expect(403);
    await as(manageOnly).get('/api/admin/facilities/fulfillment-sites').expect(403);
    await as(manageOnly).post('/api/admin/facilities', facilityBody(t[0]!.id)).expect(403);
    expect(await ra.prisma.facility.count()).toBe(before);
    const readAndManage = await user([await role(['facilities:read', 'facilities:manage'])]);
    await as(readAndManage).get('/api/admin/facilities/fulfillment-sites').expect(200);
    const made = await as(readAndManage).post('/api/admin/facilities', facilityBody(t[0]!.id));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(await ra.prisma.facility.count()).toBe(before + 1);

    // Managing types is ADMIN only for now: no custom role may hold it.
    const reserved = await as(admin).post('/api/admin/identity/roles', {
      code: `FAC_T_${randomUUID().slice(0, 6).toUpperCase()}`,
      name: 'Správce typů',
      description: '',
      permissions: ['facilities:types_manage'],
      reason: 'attempt',
    });
    expect(reserved.status).toBe(422);
    expect(reserved.body.code).toBe('SECURITY_PERMISSION_RESERVED');
  });

  it("the facility's own country, independent of the serving site; only ISO 3166-1 codes", async () => {
    const t = await type(`Skola SE ${tag}`, 'BED');
    // A Swedish place served by the Czech site.
    const se = await facility(t.id, { countryCode: 'SE', city: 'Stockholm', postalCode: '111 22' });
    expect(se.countryCode).toBe('SE');
    const site = await ra.prisma.site.findUniqueOrThrow({ where: { id: INITIAL_SITE_ID } });
    expect(site.countryCode).toBe('CZ');
    for (const bad of ['EU', 'ZZ', 'QQ']) {
      const res = await as(admin).post(
        '/api/admin/facilities',
        facilityBody(t.id, { countryCode: bad as 'SE' }),
      );
      expect(res.status, bad).toBe(400);
    }
  });

  it('a site serving a facility is not deactivated (FACILITIES_SERVED, also in the DB)', async () => {
    const code = `FS-${randomUUID().slice(0, 4).toUpperCase()}`;
    const created = await as(admin).post('/api/admin/sites', {
      code,
      name: 'Provozovna jen pro zařízení',
      countryCode: 'CZ',
      addressLine1: 'Skladová 1',
      addressLine2: null,
      postalCode: '750 02',
      city: 'Přerov',
      timeZone: 'Europe/Prague',
      defaultLocale: 'cs-CZ',
      defaultCurrency: 'CZK',
      capabilities: ['WAREHOUSE'],
      reason: 'facilities site test',
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const siteId = (created.body as { id: string }).id;
    await as(admin)
      .post(`/api/admin/sites/${siteId}/warehouses`, {
        requestId: randomUUID(),
        code: `${code}-W`,
        name: 'Sklad',
        reason: 'first warehouse',
      })
      .expect(201);
    const t = await type(`Domov FS ${tag}`);
    await facility(t.id, { fulfillmentSiteId: siteId });
    const res = await as(admin).post(`/api/admin/sites/${siteId}/deactivate`, {
      reason: 'test',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(JSON.stringify(res.body)).toContain('FACILITIES_SERVED');
  });
});
