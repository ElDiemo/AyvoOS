import { Injectable } from '@nestjs/common';
import {
  OVERHEAD_SUBJECT,
  PROCESSING_STEPS,
  type CostRateKind,
  type CostRateRow,
  type CostRatesOverview,
  type CostRateVersion,
  type FinanceCostSubjects,
  type NewCostRateVersionRequest,
} from '@ayvo/types';
import { domainErrorWithDetails } from '../common/domain-error.js';
import { Prisma } from '../generated/finance-prisma/client.js';
import { concurrentChange, effectiveAt } from './billing-settings.service.js';
import { CoreClient } from './core-client.js';
import type { FinanceCaller } from './finance-access.guard.js';
import { allocateFinanceSerial, FinanceOperations } from './finance-operations.js';
import { FinancePrismaService } from './finance-prisma.service.js';

type Row = Prisma.CostRateVersionGetPayload<object>;

/** Today in Europe/Prague (YYYY-MM-DD) — the day the overview resolves rates for. */
export const pragueDay = (now: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(now);
const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

const PROCESSING_NAMES: Record<(typeof PROCESSING_STEPS)[number], string> = {
  FILLING: 'Plnění',
  WASHING: 'Mytí',
  LABELLING: 'Etiketování',
};
const UNIT: Record<CostRateKind, CostRateRow['unit']> = {
  FILL_LITRE: 'LITRE',
  COMPONENT_PIECE: 'PIECE',
  PROCESSING_PIECE: 'PIECE',
  OVERHEAD_MONTH: 'MONTH',
};

interface Subject {
  kind: CostRateKind;
  key: string;
  name: string;
  active: boolean;
}

/** The subjects to price: the catalogue's products and components (core), the fixed ones here. */
export function costSubjects(catalogue: FinanceCostSubjects): Subject[] {
  return [
    ...catalogue.products.map((p) => ({
      kind: 'FILL_LITRE' as const,
      key: p.code,
      name: p.name,
      active: p.active,
    })),
    ...catalogue.components.map((c) => ({
      kind: 'COMPONENT_PIECE' as const,
      key: c.code,
      name: c.name,
      active: c.active,
    })),
    ...PROCESSING_STEPS.map((s) => ({
      kind: 'PROCESSING_PIECE' as const,
      key: s,
      name: PROCESSING_NAMES[s],
      active: true,
    })),
    { kind: 'OVERHEAD_MONTH' as const, key: OVERHEAD_SUBJECT, name: 'Režie AYVO', active: true },
  ];
}

/**
 * The rate of one subject on a day as known at `asOf` (default: now): the version with the latest
 * effective_from ≤ day, then the highest revision, among versions recorded by `asOf`. A version
 * recorded later — also one for an earlier day — never changes an answer given before it (a closed
 * month stays reproducible; a correction is a new version, visible from its recording on).
 */
export function rateOn<T extends { effectiveFrom: Date; recordedAt: Date; revision: bigint }>(
  versions: readonly T[],
  day: string,
  asOf: Date = new Date(),
): T | null {
  return effectiveAt(versions, dayDate(day), asOf);
}

/**
 * Finance → Nastavení → Nákladové sazby (ADR 0050). Finance is the one owner of the rates; the core
 * names the catalogue subjects (finance:cost_rates_read, checked by the core on the forwarded
 * session as well). An active subject without a rate in force is MISSING ("Chybí cena"), never 0.
 */
@Injectable()
export class CostRatesService {
  constructor(
    private readonly prisma: FinancePrismaService,
    private readonly operations: FinanceOperations,
    private readonly core: CoreClient,
  ) {}

  async overview(caller: FinanceCaller, now: Date = new Date()): Promise<CostRatesOverview> {
    const day = pragueDay(now);
    const [catalogue, versions] = await Promise.all([
      this.core.costSubjects(caller.sessionToken),
      this.prisma.costRateVersion.findMany({ orderBy: { revision: 'desc' } }),
    ]);
    const byKey = new Map<string, Row[]>();
    for (const v of versions) {
      const k = `${v.kind}|${v.subjectKey}`;
      byKey.set(k, [...(byKey.get(k) ?? []), v]);
    }
    const rows: CostRateRow[] = [];
    for (const s of costSubjects(catalogue)) {
      const history = byKey.get(`${s.kind}|${s.key}`) ?? [];
      if (!s.active && history.length === 0) continue; // an archived subject never priced
      const current = rateOn(history, day, now);
      const upcoming =
        history
          .filter((v) => iso(v.effectiveFrom) > day)
          .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1))[0] ?? null;
      rows.push({
        kind: s.kind,
        subjectKey: s.key,
        subjectName: s.name,
        unit: UNIT[s.kind],
        status: !s.active ? 'INACTIVE' : current ? 'PRICED' : 'MISSING',
        current: current ? version(current) : null,
        upcoming: upcoming ? version(upcoming) : null,
        history: history.map(version),
      });
    }
    return { day, rows, missing: rows.filter((r) => r.status === 'MISSING').length };
  }

  async newVersion(
    req: NewCostRateVersionRequest,
    caller: FinanceCaller,
  ): Promise<CostRateVersion> {
    const { userId, displayName } = caller.principal;
    // The subject must be an ACTIVE subject today (a product or component from the core contract).
    const catalogue = await this.core.costSubjects(caller.sessionToken);
    const subject = costSubjects(catalogue).find(
      (s) => s.kind === req.kind && s.key === req.subjectKey,
    );
    if (!subject || !subject.active)
      throw domainErrorWithDetails(422, 'COST_SUBJECT_UNKNOWN', 'Unknown or inactive subject', {
        kind: req.kind,
        subjectKey: req.subjectKey,
      });
    const { result } = await this.operations.run(
      'COST_RATE_VERSION',
      req.requestId,
      {
        kind: req.kind,
        subjectKey: req.subjectKey,
        amount: req.amount,
        effectiveFrom: req.effectiveFrom,
        reason: req.reason,
        expectedRevision: req.expectedRevision,
        actorId: userId,
      },
      async (tx) => {
        // The counter row is locked until commit: the check below sees every committed revision.
        const revision = await allocateFinanceSerial(tx, 'cost_rate_revision');
        const newest = await tx.costRateVersion.findFirst({
          where: {
            kind: req.kind,
            subjectKey: req.subjectKey,
            effectiveFrom: dayDate(req.effectiveFrom),
          },
          orderBy: { revision: 'desc' },
          select: { revision: true },
        });
        if ((newest ? Number(newest.revision) : null) !== req.expectedRevision)
          throw concurrentChange();
        const row = await tx.costRateVersion.create({
          data: {
            revision,
            kind: req.kind,
            subjectKey: req.subjectKey,
            subjectName: subject.name,
            amount: new Prisma.Decimal(req.amount),
            effectiveFrom: dayDate(req.effectiveFrom),
            reason: req.reason,
            recordedBy: userId,
            recordedByName: displayName,
            requestId: req.requestId,
          },
        });
        return { id: row.id };
      },
    );
    return version(
      await this.prisma.costRateVersion.findUniqueOrThrow({ where: { id: result.id } }),
    );
  }
}

function version(r: Row): CostRateVersion {
  return {
    id: r.id,
    revision: Number(r.revision),
    kind: r.kind as CostRateKind,
    subjectKey: r.subjectKey,
    subjectName: r.subjectName,
    amount: r.amount.toFixed(),
    currency: 'CZK',
    effectiveFrom: iso(r.effectiveFrom),
    reason: r.reason,
    recordedAt: r.recordedAt.toISOString(),
    recordedByName: r.recordedByName,
  };
}
