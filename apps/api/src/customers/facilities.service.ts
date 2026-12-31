import type {
  CreateFacilityRequest,
  CreateFacilityTypeRequest,
  FacilityDetail,
  FacilitySummary,
  FacilityType,
  FacilityTypeStatusRequest,
} from '@ayvo/types';
import { Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { formatCode } from '../common/codes.js';
import { domainError } from '../common/domain-error.js';
import { allocateSerials } from '../database/code-counters.js';
import { OperationRequestsService } from '../database/operation-requests.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { lockSiteShared, SiteDependencyRegistry } from '../sites/site-dependencies.js';
import { servingSite } from './hotels.service.js';

/** FC numbering of its own (ADR 0053); never HT, never resolved from a bare number. */
export const FACILITY_PREFIX = 'FC-';

const facilityInclude = {
  fulfillmentSite: { select: { code: true, name: true } },
  facilityType: { select: { id: true, name: true, active: true } },
  creator: { select: { displayName: true } },
} satisfies Prisma.FacilityInclude;
type FacilityRecord = Prisma.FacilityGetPayload<{ include: typeof facilityInclude }>;

const typeSelect = {
  id: true,
  name: true,
  defaultCapacityUnit: true,
  active: true,
} satisfies Prisma.FacilityTypeSelect;

/**
 * Zákazníci beside hotels (ADR 0053): facility types (data, never "Hotel") and facilities with
 * their own FC numbering, a type, a delivery address and an explicitly chosen serving site.
 * Hotels are never read or written here. Creating a facility creates no payer, role, user or
 * portal access, and no orders, plans, transport or Finance.
 */
@Injectable()
export class FacilitiesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: OperationRequestsService,
    private readonly audit: AuditService,
    private readonly siteDependencies: SiteDependencyRegistry,
  ) {}

  /** A site serving facilities stays active, exactly as one serving hotels (doc 022 §7). */
  onModuleInit(): void {
    this.siteDependencies.register(async (siteId, db) => {
      const n = await db.facility.count({ where: { fulfillmentSiteId: siteId } });
      return n > 0
        ? [{ code: 'FACILITIES_SERVED', detail: `${n} facility(ies) are served by this site` }]
        : [];
    });
  }

  // --- Types ------------------------------------------------------------------------------------

  /** Every type with its status (facilities:types_manage): the administration of types. */
  async types(): Promise<FacilityType[]> {
    const rows = await this.prisma.facilityType.findMany({
      select: typeSelect,
      orderBy: { name: 'asc' },
    });
    return rows.map(toType);
  }

  /** Active types (facilities:read): selectable also before their first facility. */
  async activeTypes(): Promise<FacilityType[]> {
    const rows = await this.prisma.facilityType.findMany({
      where: { active: true },
      select: typeSelect,
      orderBy: { name: 'asc' },
    });
    return rows.map(toType);
  }

  async createType(actorId: string, input: CreateFacilityTypeRequest): Promise<FacilityType> {
    const name = input.name.trim();
    const { result } = await this.operations.run(
      'FACILITY_TYPE_CREATE',
      input.requestId,
      { actorId, ...input, requestId: undefined },
      async (tx) => {
        // One type per name regardless of case: a clear 409 rather than the index's error.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('facility-type-name'))`;
        const taken = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "facility_types" WHERE lower(btrim("name")) = lower(${name})`;
        if (taken.length) {
          throw domainError(409, 'FACILITY_TYPE_NAME_TAKEN', 'A facility type of this name exists');
        }
        const row = await tx.facilityType.create({
          data: {
            name,
            defaultCapacityUnit: input.defaultCapacityUnit,
            createdBy: actorId,
            operationRequestId: input.requestId,
          },
          select: typeSelect,
        });
        await this.audit.record(
          {
            type: 'FACILITY_TYPE_CREATED',
            actorUserId: actorId,
            payload: { facilityType: row.id, name: row.name },
          },
          tx,
        );
        return { id: row.id };
      },
    );
    return this.type(result.id);
  }

  /** Deactivate or reactivate, with a reason; recorded, never a rewrite (ADR 0006). */
  async setTypeStatus(
    actorId: string,
    id: string,
    input: FacilityTypeStatusRequest,
  ): Promise<FacilityType> {
    await this.operations.run(
      'FACILITY_TYPE_STATUS',
      input.requestId,
      { actorId, id, ...input, requestId: undefined },
      async (tx) => {
        // The type's row lock: a facility being created on it waits (or this waits for it).
        const rows = await tx.$queryRaw<{ active: boolean }[]>`
          SELECT "active" FROM "facility_types" WHERE "id" = ${id}::uuid FOR UPDATE`;
        if (!rows.length) throw new NotFoundException('Facility type not found');
        if (rows[0]!.active === input.active) {
          throw domainError(
            409,
            'FACILITY_TYPE_STATUS_UNCHANGED',
            input.active ? 'The type is already active' : 'The type is already inactive',
          );
        }
        // The flag on the type follows this row (DB trigger), in this transaction.
        await tx.facilityTypeStatusChange.create({
          data: {
            facilityTypeId: id,
            active: input.active,
            reason: input.reason.trim(),
            recordedBy: actorId,
            operationRequestId: input.requestId,
          },
        });
        await this.audit.record(
          {
            type: 'FACILITY_TYPE_STATUS_CHANGED',
            actorUserId: actorId,
            payload: { facilityType: id, active: input.active, reason: input.reason.trim() },
          },
          tx,
        );
        return { id };
      },
    );
    return this.type(id);
  }

  private async type(id: string): Promise<FacilityType> {
    const row = await this.prisma.facilityType.findUnique({ where: { id }, select: typeSelect });
    if (!row) throw new NotFoundException('Facility type not found');
    return toType(row);
  }

  // --- Facilities -------------------------------------------------------------------------------

  async list(): Promise<FacilitySummary[]> {
    const rows = await this.prisma.facility.findMany({
      include: facilityInclude,
      orderBy: { name: 'asc' },
    });
    return rows.map(toSummary);
  }

  /** By its FC code only (the route validates the prefix); never a hotel. */
  async detail(code: string): Promise<FacilityDetail> {
    const row = await this.prisma.facility.findUnique({
      where: { code },
      include: facilityInclude,
    });
    if (!row) throw new NotFoundException('Facility not found');
    return {
      ...toSummary(row),
      address: {
        addressLine1: row.addressLine1,
        addressLine2: row.addressLine2,
        postalCode: row.postalCode,
        city: row.city,
        countryCode: row.countryCode,
      },
      createdBy: row.creator.displayName,
    };
  }

  async create(actorId: string, input: CreateFacilityRequest): Promise<FacilityDetail> {
    const { result } = await this.operations.run(
      'FACILITY_CREATE',
      input.requestId,
      { actorId, ...input, requestId: undefined },
      async (tx) => {
        // The type first (its row lock, as the DB trigger), then the site (as for hotels).
        const type = await tx.$queryRaw<{ active: boolean }[]>`
          SELECT "active" FROM "facility_types" WHERE "id" = ${input.facilityTypeId}::uuid FOR SHARE`;
        if (!type.length || !type[0]!.active) {
          throw domainError(
            422,
            'FACILITY_TYPE_INACTIVE',
            'A new facility needs an existing, active facility type',
          );
        }
        await lockSiteShared(tx, input.fulfillmentSiteId);
        const site = await tx.site.findFirst({
          where: { id: input.fulfillmentSiteId, ...servingSite },
          select: { id: true },
        });
        if (!site) {
          throw domainError(
            422,
            'FULFILLMENT_SITE_INVALID',
            'The fulfilment site must be an active site with a created warehouse',
          );
        }
        const { first: serial } = await allocateSerials(tx, 'facility', 1);
        const row = await tx.facility.create({
          data: {
            serial,
            code: formatCode(FACILITY_PREFIX, serial),
            facilityTypeId: input.facilityTypeId,
            name: input.name,
            addressLine1: input.addressLine1,
            addressLine2: input.addressLine2,
            postalCode: input.postalCode,
            city: input.city,
            countryCode: input.countryCode,
            fulfillmentSiteId: site.id,
            capacity: input.capacity,
            capacityUnit: input.capacityUnit,
            createdBy: actorId,
            operationRequestId: input.requestId,
          },
        });
        await this.audit.record(
          {
            type: 'FACILITY_CREATED',
            actorUserId: actorId,
            siteId: site.id,
            payload: {
              facility: row.code,
              facilityType: input.facilityTypeId,
              name: row.name,
              country: row.countryCode,
            },
          },
          tx,
        );
        return { code: row.code };
      },
    );
    return this.detail(result.code);
  }
}

function toType(row: {
  id: string;
  name: string;
  defaultCapacityUnit: string | null;
  active: boolean;
}): FacilityType {
  return {
    id: row.id,
    name: row.name,
    defaultCapacityUnit: row.defaultCapacityUnit as FacilityType['defaultCapacityUnit'],
    active: row.active,
  };
}

function toSummary(row: FacilityRecord): FacilitySummary {
  return {
    code: row.code,
    name: row.name,
    city: row.city,
    countryCode: row.countryCode,
    fulfillmentSite: row.fulfillmentSite,
    type: row.facilityType,
    capacity: row.capacity,
    capacityUnit: row.capacityUnit as FacilitySummary['capacityUnit'],
    createdAt: row.createdAt.toISOString(),
  };
}
