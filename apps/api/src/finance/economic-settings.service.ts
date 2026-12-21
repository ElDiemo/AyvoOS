import { Injectable } from '@nestjs/common';
import {
  ECONOMIC_SETTING_KEYS,
  ECONOMIC_SETTINGS,
  isLinkableSetting,
  offerProgramSchema,
  type EconomicSettingKey,
  type EconomicSettingRow,
  type EconomicSettingsOverview,
  type EconomicSettingVersion,
  type NewEconomicSettingVersionRequest,
  type NewOfferProgramVersionRequest,
  type OfferProgram,
  type OfferProgramRow,
  type OfferProgramVersion,
} from '@ayvo/types';
import { domainErrorWithDetails } from '../common/domain-error.js';
import { Prisma } from '../generated/finance-prisma/client.js';
import { concurrentChange } from './billing-settings.service.js';
import { costSubjects, pragueDay, rateOn } from './cost-rates.service.js';
import { CoreClient } from './core-client.js';
import type { FinanceCaller } from './finance-access.guard.js';
import { allocateFinanceSerial, FinanceOperations } from './finance-operations.js';
import { FinancePrismaService } from './finance-prisma.service.js';

type SettingRow = Prisma.EconomicSettingVersionGetPayload<object>;
type ProgramRow = Prisma.OfferProgramVersionGetPayload<object>;

const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const ECONOMICS_HREF = '/finance/settings/economics';
const COST_RATES_HREF = '/finance/settings/cost-rates';

function settingVersion(r: SettingRow): EconomicSettingVersion {
  return {
    id: r.id,
    revision: Number(r.revision),
    key: r.key as EconomicSettingKey,
    value: r.value === null ? null : r.value.toFixed(),
    costRateSubject: r.costRateSubject,
    unit: r.unit,
    currency: r.currency,
    status: r.status as EconomicSettingVersion['status'],
    effectiveFrom: iso(r.effectiveFrom),
    source: r.source,
    note: r.note,
    recordedAt: r.recordedAt.toISOString(),
    recordedByName: r.recordedByName,
  };
}

function programVersion(r: ProgramRow): OfferProgramVersion {
  const content = r.content as { recipes: unknown; products: unknown };
  return {
    id: r.id,
    revision: Number(r.revision),
    program: offerProgramSchema.parse({
      code: r.code,
      label: r.label,
      recipes: content.recipes,
      products: content.products,
    }),
    effectiveFrom: iso(r.effectiveFrom),
    source: r.source,
    note: r.note,
    recordedAt: r.recordedAt.toISOString(),
    recordedByName: r.recordedByName,
  };
}

const upcomingOf = <T extends { effectiveFrom: Date }>(rows: readonly T[], day: string) =>
  rows
    .filter((v) => iso(v.effectiveFrom) > day)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1))[0] ?? null;

/** A setting the calculation uses: its value (or a missing linked rate = null) and where from. */
export interface ResolvedSetting {
  value: Prisma.Decimal | null;
  status: EconomicSettingVersion['status'];
  source: string;
}

/**
 * Finance → Nastavení → Ekonomika (ADR 0052 rev. 3, P0b): the offer inputs Finance owns, as
 * append-only versions (the day a value applies from, the moment it was recorded). The calculation
 * resolves the version in force; a version recorded later never changes an earlier answer (`asOf`).
 */
@Injectable()
export class EconomicSettingsService {
  constructor(
    private readonly prisma: FinancePrismaService,
    private readonly operations: FinanceOperations,
    private readonly core: CoreClient,
  ) {}

  /** The COMPONENT_PIECE rates in force on the day, by component code. */
  private async componentRates(day: string, asOf: Date) {
    const versions = await this.prisma.costRateVersion.findMany({
      where: { kind: 'COMPONENT_PIECE' },
    });
    const by = new Map<string, typeof versions>();
    for (const v of versions) by.set(v.subjectKey, [...(by.get(v.subjectKey) ?? []), v]);
    return (code: string) => {
      const rows = by.get(code) ?? [];
      return { rate: rateOn(rows, day, asOf), name: rows.at(-1)?.subjectName ?? code };
    };
  }

  /**
   * The settings in force on `day` as known at `asOf`, for the calculation. A linked bottle, pump
   * or label takes its component's rate in force (missing rate = null value, never 0).
   */
  async resolve(day: string, asOf: Date): Promise<Map<EconomicSettingKey, ResolvedSetting>> {
    const [rows, componentRate] = await Promise.all([
      this.prisma.economicSettingVersion.findMany(),
      this.componentRates(day, asOf),
    ]);
    const out = new Map<EconomicSettingKey, ResolvedSetting>();
    for (const key of ECONOMIC_SETTING_KEYS) {
      const v = rateOn(
        rows.filter((r) => r.key === key),
        day,
        asOf,
      );
      if (!v) continue;
      const where = `Nastavení ekonomiky, od ${iso(v.effectiveFrom)}, rev. ${v.revision}`;
      if (v.costRateSubject) {
        const { rate, name } = componentRate(v.costRateSubject);
        out.set(key, {
          value: rate ? rate.amount : null,
          status: v.status as ResolvedSetting['status'],
          source: rate
            ? `${v.source} – sazba komponenty ${name} v Nákladových sazbách (od ${iso(rate.effectiveFrom)}, rev. ${rate.revision}); ${where}`
            : `${v.source} – sazba komponenty ${name} v Nákladových sazbách chybí; ${where}`,
        });
      } else
        out.set(key, {
          value: v.value,
          status: v.status as ResolvedSetting['status'],
          source: `${v.source} (${where})`,
        });
    }
    return out;
  }

  /** The programme in force on `day` as known at `asOf`, with its version, or null. */
  async program(
    code: string,
    day: string,
    asOf: Date,
  ): Promise<{ program: OfferProgram; source: string } | null> {
    const rows = await this.prisma.offerProgramVersion.findMany({ where: { code } });
    const v = rateOn(rows, day, asOf);
    if (!v) return null;
    return {
      program: programVersion(v).program,
      source: `${v.source} (Nastavení ekonomiky, program ${v.code} od ${iso(v.effectiveFrom)}, rev. ${v.revision})`,
    };
  }

  async overview(caller: FinanceCaller, now: Date = new Date()): Promise<EconomicSettingsOverview> {
    const day = pragueDay(now);
    const [catalogue, settings, programs, overheads, componentRate] = await Promise.all([
      this.core.costSubjects(caller.sessionToken),
      this.prisma.economicSettingVersion.findMany({ orderBy: { revision: 'desc' } }),
      this.prisma.offerProgramVersion.findMany({ orderBy: { revision: 'desc' } }),
      this.prisma.costRateVersion.findMany({ where: { kind: 'OVERHEAD_MONTH' } }),
      this.componentRates(day, now),
    ]);
    const rows: EconomicSettingRow[] = ECONOMIC_SETTING_KEYS.map((key) => {
      const meta = ECONOMIC_SETTINGS[key];
      const history = settings.filter((s) => s.key === key);
      const current = rateOn(history, day, now);
      const linked = current?.costRateSubject ? componentRate(current.costRateSubject) : null;
      const resolved = current
        ? current.costRateSubject
          ? (linked?.rate?.amount.toFixed() ?? null)
          : current.value!.toFixed()
        : null;
      return {
        key,
        group: meta.group,
        label: meta.label,
        unit: meta.unit,
        currency: meta.currency,
        linkable: isLinkableSetting(key),
        status: resolved === null ? 'MISSING' : 'SET',
        current: current ? settingVersion(current) : null,
        resolved,
        linkedRate:
          current?.costRateSubject && linked
            ? {
                subjectName: linked.name,
                amount: linked.rate ? linked.rate.amount.toFixed() : null,
                href: COST_RATES_HREF,
              }
            : null,
        upcoming: (() => {
          const u = upcomingOf(history, day);
          return u ? settingVersion(u) : null;
        })(),
        history: history.map(settingVersion),
      };
    });
    const codes = [...new Set(programs.map((p) => p.code))].sort();
    const programRows: OfferProgramRow[] = codes.map((code) => {
      const history = programs.filter((p) => p.code === code);
      const current = rateOn(history, day, now);
      const upcoming = upcomingOf(history, day);
      return {
        code,
        current: current ? programVersion(current) : null,
        upcoming: upcoming ? programVersion(upcoming) : null,
        history: history.map(programVersion),
      };
    });
    // The overhead stays in Nákladové sazby: shown here with its link, never a second value.
    const items = [...new Set(overheads.map((o) => o.subjectKey))]
      .map((k) =>
        rateOn(
          overheads.filter((o) => o.subjectKey === k),
          day,
          now,
        ),
      )
      .filter((v): v is NonNullable<typeof v> => !!v);
    const subjects = costSubjects(catalogue);
    return {
      day,
      rows,
      missing: rows.filter((r) => r.status === 'MISSING').length,
      programs: programRows,
      centralOverhead: {
        amount: items.reduce((s, v) => s.plus(v.amount), new Prisma.Decimal(0)).toFixed(),
        items: items.length,
        href: COST_RATES_HREF,
      },
      products: subjects
        .filter((s) => s.kind === 'FILL_LITRE' && s.active)
        .map((s) => ({ code: s.key, name: s.name })),
      components: subjects
        .filter((s) => s.kind === 'COMPONENT_PIECE' && s.active)
        .map((s) => ({ code: s.key, name: s.name })),
    };
  }

  /**
   * A safe retry of a request already carried out returns its stored result FIRST (the same
   * payload, or IDEMPOTENCY_CONFLICT) — whatever the catalogue says now (as #245): a component or
   * product archived meanwhile never turns a lost answer into an error.
   */
  private async replayed(
    kind: 'ECONOMIC_SETTING_VERSION' | 'OFFER_PROGRAM_VERSION',
    requestId: string,
    payload: unknown,
  ): Promise<string | null> {
    const done = await this.prisma.operationRequest.findUnique({
      where: { requestId },
      select: { result: true },
    });
    if (!done?.result) return null;
    const { result } = await this.operations.run(
      kind,
      requestId,
      payload,
      async (): Promise<{ id: string }> => {
        throw concurrentChange(); // never reached: a stored result is replayed
      },
    );
    return result.id;
  }

  async newSetting(
    req: NewEconomicSettingVersionRequest,
    caller: FinanceCaller,
  ): Promise<EconomicSettingVersion> {
    const { userId, displayName } = caller.principal;
    const meta = ECONOMIC_SETTINGS[req.key];
    const payload = { ...req, requestId: undefined, actorId: userId };
    const again = await this.replayed('ECONOMIC_SETTING_VERSION', req.requestId, payload);
    if (again)
      return settingVersion(
        await this.prisma.economicSettingVersion.findUniqueOrThrow({ where: { id: again } }),
      );
    // A link names an active per-piece component of the catalogue (never guessed).
    if (req.costRateSubject) {
      const catalogue = await this.core.costSubjects(caller.sessionToken);
      const ok = costSubjects(catalogue).some(
        (s) => s.kind === 'COMPONENT_PIECE' && s.key === req.costRateSubject && s.active,
      );
      if (!ok)
        throw domainErrorWithDetails(422, 'COST_SUBJECT_UNKNOWN', 'Unknown or inactive subject', {
          costRateSubject: req.costRateSubject,
        });
    }
    const { result } = await this.operations.run(
      'ECONOMIC_SETTING_VERSION',
      req.requestId,
      payload,
      async (tx) => {
        // The counter row is locked until commit: the check below sees every committed revision.
        const revision = await allocateFinanceSerial(tx, 'economic_setting_revision');
        const newest = await tx.economicSettingVersion.findFirst({
          where: { key: req.key, effectiveFrom: dayDate(req.effectiveFrom) },
          orderBy: { revision: 'desc' },
          select: { revision: true },
        });
        if ((newest ? Number(newest.revision) : null) !== req.expectedRevision)
          throw concurrentChange();
        const row = await tx.economicSettingVersion.create({
          data: {
            revision,
            key: req.key,
            value: req.value === null ? null : new Prisma.Decimal(req.value),
            costRateSubject: req.costRateSubject,
            unit: meta.unit,
            currency: meta.currency,
            status: req.status,
            effectiveFrom: dayDate(req.effectiveFrom),
            source: req.source,
            note: req.note,
            recordedBy: userId,
            recordedByName: displayName,
            requestId: req.requestId,
          },
        });
        return { id: row.id };
      },
    );
    return settingVersion(
      await this.prisma.economicSettingVersion.findUniqueOrThrow({ where: { id: result.id } }),
    );
  }

  async newProgram(
    req: NewOfferProgramVersionRequest,
    caller: FinanceCaller,
  ): Promise<OfferProgramVersion> {
    const { userId, displayName } = caller.principal;
    const payload = { ...req, requestId: undefined, actorId: userId };
    const again = await this.replayed('OFFER_PROGRAM_VERSION', req.requestId, payload);
    if (again)
      return programVersion(
        await this.prisma.offerProgramVersion.findUniqueOrThrow({ where: { id: again } }),
      );
    // A recipe's link names an active product of the catalogue (its FILL_LITRE rate).
    const links = req.program.recipes.map((r) => r.catalogProductCode).filter((c) => c !== null);
    if (links.length) {
      const catalogue = await this.core.costSubjects(caller.sessionToken);
      const products = new Set(
        costSubjects(catalogue)
          .filter((s) => s.kind === 'FILL_LITRE' && s.active)
          .map((s) => s.key),
      );
      const unknown = links.filter((c) => !products.has(c));
      if (unknown.length)
        throw domainErrorWithDetails(422, 'COST_SUBJECT_UNKNOWN', 'Unknown or inactive subject', {
          catalogProductCode: unknown[0],
        });
    }
    const { code, label, recipes, products } = req.program;
    const { result } = await this.operations.run(
      'OFFER_PROGRAM_VERSION',
      req.requestId,
      payload,
      async (tx) => {
        const revision = await allocateFinanceSerial(tx, 'offer_program_revision');
        const newest = await tx.offerProgramVersion.findFirst({
          where: { code, effectiveFrom: dayDate(req.effectiveFrom) },
          orderBy: { revision: 'desc' },
          select: { revision: true },
        });
        if ((newest ? Number(newest.revision) : null) !== req.expectedRevision)
          throw concurrentChange();
        const row = await tx.offerProgramVersion.create({
          data: {
            revision,
            code,
            label,
            content: { recipes, products } as Prisma.InputJsonValue,
            effectiveFrom: dayDate(req.effectiveFrom),
            source: req.source,
            note: req.note,
            recordedBy: userId,
            recordedByName: displayName,
            requestId: req.requestId,
          },
        });
        return { id: row.id };
      },
    );
    return programVersion(
      await this.prisma.offerProgramVersion.findUniqueOrThrow({ where: { id: result.id } }),
    );
  }
}
