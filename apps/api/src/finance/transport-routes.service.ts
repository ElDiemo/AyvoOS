import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateTransportRouteRequest,
  NewTransportRouteVersionRequest,
  TransportRoute,
  TransportRouteEffective,
} from '@ayvo/types';
import { domainError } from '../common/domain-error.js';
import { Prisma } from '../generated/finance-prisma/client.js';
import { concurrentChange, effectiveAt } from './billing-settings.service.js';
import { CoreClient } from './core-client.js';
import { pragueDay } from './cost-rates.service.js';
import type { FinanceCaller } from './finance-access.guard.js';
import { allocateFinanceSerial, FinanceOperations } from './finance-operations.js';
import { FinancePrismaService } from './finance-prisma.service.js';
import { selectRoute } from './transport-route-select.js';
import { rateInclude } from './transport-rates.service.js';

const include = {
  versions: {
    include: { rate: { select: { code: true } } },
    orderBy: { revision: 'desc' as const },
  },
};
type RouteRow = Prisma.TransportRouteGetPayload<{ include: typeof include }>;
type Route = Pick<
  RouteRow,
  'scope' | 'direction' | 'siteCode' | 'countryCode' | 'postalFrom' | 'postalTo'
>;
const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const invalid = (why: string) => domainError(422, 'TRANSPORT_ROUTE_INVALID', why);

/**
 * Finance → Dopravní trasy (ADR 0051): the route key per direction — a ZONE default (site +
 * country + optional postal range) or a HOTEL exception — and append-only versions naming the
 * rate from a day. Never a carrier call, never a change of an order or shipment.
 */
@Injectable()
export class TransportRoutesService {
  constructor(
    private readonly prisma: FinancePrismaService,
    private readonly operations: FinanceOperations,
    private readonly core: CoreClient,
  ) {}

  async list(now: Date = new Date()): Promise<TransportRoute[]> {
    const rows = await this.prisma.transportRoute.findMany({ include, orderBy: { serial: 'asc' } });
    return rows.map((r) => route(r, pragueDay(now), now));
  }

  async create(req: CreateTransportRouteRequest, caller: FinanceCaller): Promise<TransportRoute> {
    const { userId, displayName } = caller.principal;
    if (req.scope === 'ZONE') {
      if (req.siteCode === null || req.countryCode === null || req.hotelId !== null)
        throw invalid('A zone route names its site and country, and no hotel');
      if ((req.postalFrom === null) !== (req.postalTo === null))
        throw invalid('A postal range needs both bounds');
      if (
        req.postalFrom !== null &&
        (req.postalFrom.length !== req.postalTo!.length || req.postalFrom > req.postalTo!)
      )
        throw invalid('A postal range: the same length, from ≤ to');
    } else if (
      req.hotelId === null ||
      req.siteCode !== null ||
      req.countryCode !== null ||
      req.postalFrom !== null ||
      req.postalTo !== null
    )
      throw invalid('A hotel exception names only its hotel');
    // The hotel must exist in the core (no FK across units); its code is kept for display.
    let hotelCode: string | null = null;
    if (req.hotelId !== null) {
      const hotel = (await this.core.lookupHotels(caller.sessionToken, [req.hotelId])).get(
        req.hotelId,
      );
      if (!hotel) throw invalid('Unknown hotel');
      hotelCode = hotel.code;
    }
    const key: Route = {
      scope: req.scope,
      direction: req.direction,
      siteCode: req.siteCode,
      countryCode: req.countryCode,
      postalFrom: req.postalFrom,
      postalTo: req.postalTo,
    };
    const rate = await this.checkRate(key, req.version.rateCode);
    const { result } = await this.operations.run(
      'TRANSPORT_ROUTE_CREATE',
      req.requestId,
      { ...req, requestId: undefined, actorId: userId },
      async (tx) => {
        const taken = await tx.transportRoute.findFirst({
          where:
            req.scope === 'HOTEL'
              ? { scope: 'HOTEL', direction: req.direction, hotelId: req.hotelId }
              : {
                  scope: 'ZONE',
                  direction: req.direction,
                  siteCode: req.siteCode,
                  countryCode: req.countryCode,
                  postalFrom: req.postalFrom,
                  postalTo: req.postalTo,
                },
          select: { code: true },
        });
        if (taken)
          throw domainError(
            409,
            'TRANSPORT_ROUTE_EXISTS',
            `The route exists (${taken.code}): add a version`,
          );
        const serial = await allocateFinanceSerial(tx, 'transport_route');
        const row = await tx.transportRoute.create({
          data: {
            serial,
            code: `RT-${String(serial).padStart(6, '0')}`,
            ...key,
            hotelId: req.hotelId,
            hotelCode,
            createdBy: userId,
            createdByName: displayName,
            requestId: req.requestId,
          },
        });
        const revision = await allocateFinanceSerial(tx, 'transport_route_revision');
        await tx.transportRouteVersion.create({
          data: {
            revision,
            routeId: row.id,
            effectiveFrom: dayDate(req.version.effectiveFrom),
            rateId: rate.id,
            reason: req.version.reason,
            recordedBy: userId,
            recordedByName: displayName,
            requestId: req.requestId,
          },
        });
        return { code: row.code };
      },
    );
    return this.byCode(result.code);
  }

  async newVersion(
    code: string,
    req: NewTransportRouteVersionRequest,
    caller: FinanceCaller,
  ): Promise<TransportRoute> {
    const { userId, displayName } = caller.principal;
    const line = await this.prisma.transportRoute.findUnique({ where: { code } });
    if (!line) throw new NotFoundException('Transport route not found');
    const rate = await this.checkRate(line, req.version.rateCode);
    await this.operations.run(
      'TRANSPORT_ROUTE_VERSION',
      req.requestId,
      { code, ...req, requestId: undefined, actorId: userId },
      async (tx) => {
        // Lock the counter first, then compare (as the rates of #245/#247).
        const revision = await allocateFinanceSerial(tx, 'transport_route_revision');
        const newest = await tx.transportRouteVersion.findFirst({
          where: { routeId: line.id },
          orderBy: { revision: 'desc' },
          select: { revision: true },
        });
        if (Number(newest?.revision ?? 0) !== req.expectedRevision) throw concurrentChange();
        await tx.transportRouteVersion.create({
          data: {
            revision,
            routeId: line.id,
            effectiveFrom: dayDate(req.version.effectiveFrom),
            rateId: rate.id,
            reason: req.version.reason,
            recordedBy: userId,
            recordedByName: displayName,
            requestId: req.requestId,
          },
        });
        return { code };
      },
    );
    return this.byCode(code);
  }

  /**
   * What prices this hotel's transport on `day`, per direction — the very choice of the result
   * (`selectRoute`) on the hotel's current serving site and address, as known now. Read only.
   */
  async effective(
    hotelId: string,
    day: string,
    caller: FinanceCaller,
  ): Promise<TransportRouteEffective> {
    const hotel = (await this.core.lookupHotels(caller.sessionToken, [hotelId])).get(hotelId);
    if (!hotel) throw new NotFoundException('Hotel not found');
    const now = new Date();
    const siteCode = hotel.fulfillmentSiteCode ?? null;
    const routes = await this.prisma.transportRoute.findMany({
      include: {
        versions: {
          include: {
            rate: {
              select: {
                id: true,
                code: true,
                siteCode: true,
                countryCode: true,
                postalFrom: true,
                postalTo: true,
              },
            },
          },
        },
      },
    });
    const rates = new Map(
      (await this.prisma.transportRate.findMany({ include: rateInclude })).map((x) => [x.code, x]),
    );
    const directions = (['OUTBOUND', 'RETURN'] as const).map((direction) => {
      if (siteCode === null)
        return {
          direction,
          status: 'NO_SITE' as const,
          source: null,
          routeCode: null,
          candidates: [],
          rate: null,
        };
      const choice = selectRoute(
        {
          direction,
          hotelId,
          siteCode,
          countryCode: hotel.countryCode,
          postalCode: hotel.postalCode,
        },
        routes,
        day,
        now,
      );
      const row = choice.rateCode ? rates.get(choice.rateCode) : undefined;
      const v = row ? effectiveAt(row.versions, dayDate(day), now) : null;
      return {
        direction,
        status: choice.status,
        source: choice.source,
        routeCode: choice.routeCode,
        candidates: choice.status === 'AMBIGUOUS' ? (choice.candidates ?? []) : [],
        rate: row
          ? {
              code: row.code,
              carrier: row.carrier as 'PPL',
              service: row.service,
              model: row.model as 'PER_CRATE',
              rateInForce: v !== null,
              test: v?.source === 'TEST',
            }
          : null,
      };
    });
    return {
      hotelId,
      hotelCode: hotel.code,
      hotelName: hotel.name,
      siteCode,
      countryCode: hotel.countryCode,
      postalCode: hotel.postalCode,
      day,
      directions,
    };
  }

  /**
   * The rate a route may point to: the same direction; for a zone route also the same site and
   * country, and a rate with a postal range only for a route inside that range. A hotel
   * exception's site and country are checked on use (the hotel may be served elsewhere later).
   */
  private async checkRate(r: Route, rateCode: string) {
    const rate = await this.prisma.transportRate.findUnique({ where: { code: rateCode } });
    if (!rate) throw invalid('Unknown transport rate');
    if (rate.direction !== r.direction) throw invalid('The rate is for the other direction');
    if (r.scope === 'ZONE') {
      if (rate.siteCode !== r.siteCode || rate.countryCode !== r.countryCode)
        throw invalid("The rate serves another site or country than the route's zone");
      if (
        rate.postalFrom !== null &&
        (r.postalFrom === null ||
          r.postalFrom.length !== rate.postalFrom.length ||
          r.postalFrom < rate.postalFrom ||
          r.postalTo! > rate.postalTo!)
      )
        throw invalid("The rate's postal zone does not cover the route's");
    }
    return rate;
  }

  private async byCode(code: string): Promise<TransportRoute> {
    const now = new Date();
    const row = await this.prisma.transportRoute.findUniqueOrThrow({ where: { code }, include });
    return route(row, pragueDay(now), now);
  }
}

function route(r: RouteRow, day: string, now: Date): TransportRoute {
  const version = (v: RouteRow['versions'][number]) => ({
    id: v.id,
    revision: Number(v.revision),
    effectiveFrom: iso(v.effectiveFrom),
    rateCode: v.rate.code,
    reason: v.reason,
    recordedAt: v.recordedAt.toISOString(),
    recordedByName: v.recordedByName,
  });
  const current = effectiveAt(r.versions, dayDate(day), now);
  return {
    code: r.code,
    scope: r.scope as TransportRoute['scope'],
    direction: r.direction as TransportRoute['direction'],
    siteCode: r.siteCode,
    countryCode: r.countryCode,
    postalFrom: r.postalFrom,
    postalTo: r.postalTo,
    hotelId: r.hotelId,
    hotelCode: r.hotelCode,
    current: current ? version(current) : null,
    history: r.versions.map(version),
  };
}
