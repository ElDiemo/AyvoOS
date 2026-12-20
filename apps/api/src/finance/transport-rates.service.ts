import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateTransportRateRequest,
  NewTransportRateVersionRequest,
  TransportQuote,
  TransportQuoteRequest,
  TransportRate,
  TransportRateVersion,
  TransportRateVersionInput,
} from '@ayvo/types';
import { domainError } from '../common/domain-error.js';
import { Prisma } from '../generated/finance-prisma/client.js';
import { concurrentChange, effectiveAt } from './billing-settings.service.js';
import { CoreClient } from './core-client.js';
import { pragueDay } from './cost-rates.service.js';
import type { FinanceCaller } from './finance-access.guard.js';
import { allocateFinanceSerial, FinanceOperations } from './finance-operations.js';
import { FinancePrismaService } from './finance-prisma.service.js';
import { quoteTransport } from './transport-quote.js';

export const rateInclude = {
  versions: { include: { bands: true, surcharges: true }, orderBy: { revision: 'desc' as const } },
};
export type RateRow = Prisma.TransportRateGetPayload<{ include: typeof rateInclude }>;
type VersionRow = RateRow['versions'][number];
const D = (v: string) => new Prisma.Decimal(v);
const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const dec = (d: Prisma.Decimal | null) => (d === null ? null : d.toFixed());

/** The model's own fields only: a price per crate, or a pallet tariff with bands (never both). */
function checkVersion(model: string, palletUnit: string | null, v: TransportRateVersionInput) {
  const invalid = (why: string) => domainError(422, 'TRANSPORT_RATE_INVALID', why);
  if (model === 'PER_CRATE') {
    if (v.cratePrice === null) throw invalid('A price per crate is required');
    if (v.bands.length > 0 || v.cratesPerPallet !== null)
      throw invalid('A per-crate rate has no pallet bands or pallet capacity');
    return;
  }
  if (v.cratePrice !== null) throw invalid('A pallet rate has no price per crate');
  if (v.cratesPerPallet === null) throw invalid('The documented crates per pallet are required');
  if (v.bands.length === 0) throw invalid('At least one chargeable-kg band is required');
  if (
    v.volumetricKgPerM3 !== null &&
    !D(v.volumetricKgPerM3).isZero() &&
    (v.palletLengthMm === null || v.palletWidthMm === null || v.palletHeightMm === null)
  )
    throw invalid('A volumetric rule needs the pallet length, width and height');
  const rules = Boolean(v.volumetricKgPerM3 || v.minChargeableKg || v.chargeableStepKg);
  if (palletUnit === 'PER_SHIPMENT' && rules && v.chargeableRuleScope === null)
    throw invalid('A price per shipment with chargeable-kg rules must say where they apply');
  if (palletUnit === 'PER_PALLET' && v.chargeableRuleScope === 'PER_SHIPMENT')
    throw invalid('A price per pallet takes its rules per pallet');
  const sorted = [...v.bands].sort((a, b) => D(a.fromKg).comparedTo(D(b.fromKg)));
  for (let i = 0; i < sorted.length; i++) {
    if (!D(sorted[i]!.toKg).greaterThan(sorted[i]!.fromKg))
      throw invalid('A band ends after it starts');
    if (i > 0 && !D(sorted[i]!.fromKg).greaterThan(sorted[i - 1]!.toKg))
      throw invalid('Bands must not overlap');
  }
}

/**
 * Finance → Nastavení → Dopravní sazby (ADR 0050 §5): Finance owns the transport rates; the core
 * only gives the W1 crate reference for a quote. Manual and versioned; no carrier is called.
 */
@Injectable()
export class TransportRatesService {
  constructor(
    private readonly prisma: FinancePrismaService,
    private readonly operations: FinanceOperations,
    private readonly core: CoreClient,
  ) {}

  async list(now: Date = new Date()): Promise<TransportRate[]> {
    const rows = await this.prisma.transportRate.findMany({
      include: rateInclude,
      orderBy: { serial: 'asc' },
    });
    return rows.map((r) => rate(r, pragueDay(now), now));
  }

  async create(req: CreateTransportRateRequest, caller: FinanceCaller): Promise<TransportRate> {
    const { userId, displayName } = caller.principal;
    if ((req.model === 'PALLET_BAND') !== (req.palletUnit !== null))
      throw domainError(
        422,
        'TRANSPORT_RATE_INVALID',
        'A pallet unit exactly for the pallet model',
      );
    if (
      (req.postalFrom === null) !== (req.postalTo === null) ||
      (req.postalFrom ?? '') > (req.postalTo ?? '')
    )
      throw domainError(
        422,
        'TRANSPORT_RATE_INVALID',
        'A postal zone needs both bounds, from ≤ to',
      );
    checkVersion(req.model, req.palletUnit, req.version);
    const { result } = await this.operations.run(
      'TRANSPORT_RATE_CREATE',
      req.requestId,
      { ...req, requestId: undefined, actorId: userId },
      async (tx) => {
        const serial = await allocateFinanceSerial(tx, 'transport_rate');
        const row = await tx.transportRate.create({
          data: {
            serial,
            code: `TR-${String(serial).padStart(6, '0')}`,
            carrier: req.carrier,
            service: req.service,
            siteCode: req.siteCode,
            countryCode: req.countryCode,
            postalFrom: req.postalFrom,
            postalTo: req.postalTo,
            direction: req.direction,
            model: req.model,
            palletUnit: req.palletUnit,
            createdBy: userId,
            createdByName: displayName,
            requestId: req.requestId,
          },
        });
        const revision = await allocateFinanceSerial(tx, 'transport_rate_revision');
        await this.insertVersion(
          tx,
          revision,
          row.id,
          req.version,
          userId,
          displayName,
          req.requestId,
        );
        return { code: row.code };
      },
    );
    return this.byCode(result.code);
  }

  async newVersion(
    code: string,
    req: NewTransportRateVersionRequest,
    caller: FinanceCaller,
  ): Promise<TransportRate> {
    const { userId, displayName } = caller.principal;
    const line = await this.prisma.transportRate.findUnique({ where: { code } });
    if (!line) throw new NotFoundException('Transport rate not found');
    checkVersion(line.model, line.palletUnit, req.version);
    await this.operations.run(
      'TRANSPORT_RATE_VERSION',
      req.requestId,
      { code, ...req, requestId: undefined, actorId: userId },
      async (tx) => {
        // Lock the counter first (its row stays locked until commit), then compare: two writers
        // from the same revision can never both pass (as the cost rates of #245).
        const revision = await allocateFinanceSerial(tx, 'transport_rate_revision');
        const newest = await tx.transportRateVersion.findFirst({
          where: { rateId: line.id },
          orderBy: { revision: 'desc' },
          select: { revision: true },
        });
        if (Number(newest?.revision ?? 0) !== req.expectedRevision) throw concurrentChange();
        await this.insertVersion(
          tx,
          revision,
          line.id,
          req.version,
          userId,
          displayName,
          req.requestId,
        );
        return { code };
      },
    );
    return this.byCode(code);
  }

  /** A read-only quote: the version in force on the day × crates, with the W1 crate weight. */
  async quote(req: TransportQuoteRequest, caller: FinanceCaller): Promise<TransportQuote> {
    const row = await this.prisma.transportRate.findUnique({
      where: { code: req.rateCode },
      include: rateInclude,
    });
    if (!row) throw new NotFoundException('Transport rate not found');
    const day = req.day ?? pragueDay();
    const version = effectiveAt(row.versions, dayDate(day), new Date());
    let crateGrossG: string | null = null;
    // W1 is the full packed crate — an OUTBOUND weight only; a return has no documented weight.
    if (req.productCode && row.direction === 'OUTBOUND') {
      const [ref] = await this.core.shippingReferences(caller.sessionToken, [req.productCode]);
      crateGrossG = ref?.expectedPackageG ?? null;
    }
    return quoteTransport({
      rate: {
        code: row.code,
        direction: row.direction as never,
        model: row.model as never,
        palletUnit: row.palletUnit as never,
      },
      version: version ? toVersion(version) : null,
      crates: req.crates,
      crateGrossG,
      confirmedChargeableKg: req.confirmedChargeableKg,
    });
  }

  private async byCode(code: string): Promise<TransportRate> {
    const now = new Date();
    const row = await this.prisma.transportRate.findUniqueOrThrow({
      where: { code },
      include: rateInclude,
    });
    return rate(row, pragueDay(now), now);
  }

  private async insertVersion(
    tx: Prisma.TransactionClient,
    revision: bigint,
    rateId: string,
    v: TransportRateVersionInput,
    userId: string,
    displayName: string,
    requestId: string,
  ) {
    const num = (x: string | null) => (x === null ? null : D(x));
    const row = await tx.transportRateVersion.create({
      data: {
        revision,
        rateId,
        effectiveFrom: dayDate(v.effectiveFrom),
        source: v.source,
        cratePrice: num(v.cratePrice),
        cratesPerPallet: v.cratesPerPallet,
        palletTareKg: num(v.palletTareKg),
        palletLengthMm: v.palletLengthMm,
        palletWidthMm: v.palletWidthMm,
        palletHeightMm: v.palletHeightMm,
        stackable: v.stackable,
        volumetricKgPerM3: num(v.volumetricKgPerM3),
        chargeableRuleScope: v.chargeableRuleScope,
        minChargeableKg: num(v.minChargeableKg),
        chargeableStepKg: num(v.chargeableStepKg),
        reason: v.reason,
        recordedBy: userId,
        recordedByName: displayName,
        requestId,
      },
    });
    if (v.bands.length > 0)
      await tx.transportRateBand.createMany({
        data: v.bands.map((b) => ({
          versionId: row.id,
          fromKg: D(b.fromKg),
          toKg: D(b.toKg),
          price: D(b.price),
        })),
      });
    if (v.surcharges.length > 0)
      await tx.transportRateSurcharge.createMany({
        data: v.surcharges.map((s, i) => ({
          versionId: row.id,
          lineNo: i + 1,
          label: s.label,
          kind: s.kind,
          value: D(s.value),
        })),
      });
  }
}

export function toVersion(v: VersionRow): TransportRateVersion {
  return {
    id: v.id,
    revision: Number(v.revision),
    effectiveFrom: iso(v.effectiveFrom),
    source: v.source as TransportRateVersion['source'],
    cratePrice: dec(v.cratePrice),
    cratesPerPallet: v.cratesPerPallet,
    palletTareKg: dec(v.palletTareKg),
    palletLengthMm: v.palletLengthMm,
    palletWidthMm: v.palletWidthMm,
    palletHeightMm: v.palletHeightMm,
    stackable: v.stackable,
    volumetricKgPerM3: dec(v.volumetricKgPerM3),
    chargeableRuleScope: v.chargeableRuleScope as TransportRateVersion['chargeableRuleScope'],
    minChargeableKg: dec(v.minChargeableKg),
    chargeableStepKg: dec(v.chargeableStepKg),
    bands: [...v.bands]
      .sort((a, b) => a.fromKg.comparedTo(b.fromKg))
      .map((b) => ({
        fromKg: b.fromKg.toFixed(),
        toKg: b.toKg.toFixed(),
        price: b.price.toFixed(),
      })),
    surcharges: [...v.surcharges]
      .sort((a, b) => a.lineNo - b.lineNo)
      .map((s) => ({ label: s.label, kind: s.kind as 'PERCENT', value: s.value.toFixed() })),
    reason: v.reason,
    recordedAt: v.recordedAt.toISOString(),
    recordedByName: v.recordedByName,
  };
}

function rate(r: RateRow, day: string, now: Date): TransportRate {
  const current = effectiveAt(r.versions, dayDate(day), now);
  return {
    code: r.code,
    carrier: r.carrier as TransportRate['carrier'],
    service: r.service,
    siteCode: r.siteCode,
    countryCode: r.countryCode,
    postalFrom: r.postalFrom,
    postalTo: r.postalTo,
    direction: r.direction as TransportRate['direction'],
    model: r.model as TransportRate['model'],
    palletUnit: r.palletUnit as TransportRate['palletUnit'],
    current: current ? toVersion(current) : null,
    history: r.versions.map(toVersion),
  };
}
