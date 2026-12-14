import { Injectable } from '@nestjs/common';
import {
  overheadKeySchema,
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

/**
 * The subjects to price: the catalogue's products (fill per litre) and components priced per piece
 * (core), the fixed processing steps, and the named overhead items already recorded. A component
 * not priced per piece — a bulk liquid, a unit of volume or mass — is never a second rate for the
 * same fill: its product's FILL_LITRE covers it (review of #245).
 */
export function costSubjects(
  catalogue: FinanceCostSubjects,
  overheadItems: ReadonlyMap<string, string> = new Map(),
): Subject[] {
  return [
    ...catalogue.products.map((p) => ({
      kind: 'FILL_LITRE' as const,
      key: p.code,
      name: p.name,
      active: p.active,
    })),
    ...catalogue.components
      .filter((c) => c.perPiece)
      .map((c) => ({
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
    ...[...overheadItems].map(([key, name]) => ({
      kind: 'OVERHEAD_MONTH' as const,
      key,
      name,
      active: true,
    })),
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
    for (const s of costSubjects(catalogue, overheadNames(versions))) {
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
    // AYVO's overhead: the items in force on the day, summed once for the whole company.
    const inForce = rows.filter((r) => r.kind === 'OVERHEAD_MONTH' && r.current);
    const overhead = inForce.reduce((sum, r) => sum.plus(r.current!.amount), new Prisma.Decimal(0));
    return {
      day,
      rows,
      missing: rows.filter((r) => r.status === 'MISSING').length,
      overhead: { amount: overhead.toFixed(), items: inForce.length },
    };
  }

  async newVersion(
    req: NewCostRateVersionRequest,
    caller: FinanceCaller,
  ): Promise<CostRateVersion> {
    const { userId, displayName } = caller.principal;
    const payload = {
      kind: req.kind,
      subjectKey: req.subjectKey,
      subjectName: req.subjectName,
      amount: req.amount,
      effectiveFrom: req.effectiveFrom,
      reason: req.reason,
      expectedRevision: req.expectedRevision,
      actorId: userId,
    };
    // A safe retry of a request already carried out returns its stored result first (the same
    // payload, or IDEMPOTENCY_CONFLICT) — whatever the catalogue says now (review of #245).
    const done = await this.prisma.operationRequest.findUnique({
      where: { requestId: req.requestId },
      select: { result: true },
    });
    if (done?.result) {
      const { result } = await this.operations.run(
        'COST_RATE_VERSION',
        req.requestId,
        payload,
        async (): Promise<{ id: string }> => {
          throw concurrentChange(); // never reached: a stored result is replayed
        },
      );
      return version(
        await this.prisma.costRateVersion.findUniqueOrThrow({ where: { id: result.id } }),
      );
    }
    const subjectName = await this.subjectNameForWrite(req, caller);
    const { result } = await this.operations.run(
      'COST_RATE_VERSION',
      req.requestId,
      payload,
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
            subjectName,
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

  /**
   * A new write needs an ACTIVE subject now: a product or a per-piece component of the catalogue
   * (core contract), a processing step, or a named overhead item (its own key and name).
   */
  private async subjectNameForWrite(
    req: NewCostRateVersionRequest,
    caller: FinanceCaller,
  ): Promise<string> {
    const refuse = () =>
      domainErrorWithDetails(422, 'COST_SUBJECT_UNKNOWN', 'Unknown or inactive subject', {
        kind: req.kind,
        subjectKey: req.subjectKey,
      });
    if (req.kind === 'OVERHEAD_MONTH') {
      if (!overheadKeySchema.safeParse(req.subjectKey).success || !req.subjectName) throw refuse();
      return req.subjectName;
    }
    if (req.subjectName !== null) throw refuse(); // only overhead items are named by the user
    if (req.kind === 'PROCESSING_PIECE') {
      const step = PROCESSING_STEPS.find((s) => s === req.subjectKey);
      if (!step) throw refuse();
      return PROCESSING_NAMES[step];
    }
    const catalogue = await this.core.costSubjects(caller.sessionToken);
    const subject = costSubjects(catalogue).find(
      (s) => s.kind === req.kind && s.key === req.subjectKey,
    );
    if (!subject || !subject.active) throw refuse();
    return subject.name;
  }
}

/** The named overhead items recorded so far: key → the name of its newest version. */
function overheadNames(versions: readonly Row[]): Map<string, string> {
  const out = new Map<string, { name: string; revision: bigint }>();
  for (const v of versions)
    if (v.kind === 'OVERHEAD_MONTH') {
      const known = out.get(v.subjectKey);
      if (!known || v.revision > known.revision)
        out.set(v.subjectKey, { name: v.subjectName, revision: v.revision });
    }
  return new Map([...out].map(([k, v]) => [k, v.name]));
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
