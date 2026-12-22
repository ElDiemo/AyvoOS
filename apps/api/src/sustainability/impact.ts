// ADR 0055. Internal calculation over a complete, pinned ledger. Never accept scope from a client.
type Stamp = number; // UTC epoch milliseconds
type Version = { id: string; method: string; from: Stamp; until?: Stamp; source: string };
export type Factor = Version & { unit: string; kgPerUnit: number };
export type Baseline = Version & {
  hotel: string;
  product: string;
  equivalence: string;
  kgPerLitre: number;
  plasticGPerLitre: number;
  packsPerLitre: number;
};
export type Cycle = {
  id: string;
  bottle: string;
  product: string;
  hotel: string;
  group?: string;
  country: string;
  delivered: Stamp;
  closed?: Stamp;
  ml: number;
  baseline?: string;
  // Evidence checked by the ingestion layer, including justified exclusions.
  missing: string[];
  exclusions: Partial<Record<Activity['kind'], string>>;
};
export type Activity = {
  id: string;
  at: Stamp;
  kind:
    | 'bottle'
    | 'pump'
    | 'pumpEnd'
    | 'damage'
    | 'loss'
    | 'retirement'
    | 'outbound'
    | 'return'
    | 'energy'
    | 'water'
    | 'detergent'
    | 'fill'
    | 'crate'
    | 'packaging'
    | 'other';
  bottle?: string;
  pump?: string;
  quantity: number;
  unit: string;
  factor?: string;
  plasticG: number;
  packs: number;
  evidence: string;
  transport?: { km: number; payloadKg: number; capacityKg: number };
  shares: { cycle: string; fraction: number }[];
};
export type Ledger = {
  method: string;
  asOf: Stamp;
  minCycles?: number;
  factors: Factor[];
  baselines: Baseline[];
  cycles: Cycle[];
  activities: Activity[];
};
export type Scope = Partial<Pick<Cycle, 'bottle' | 'product' | 'hotel' | 'group' | 'country'>> & {
  from: Stamp;
  until: Stamp;
};
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}
function positive(n: number) {
  return Number.isFinite(n) && n > 0;
}
function stamp(n: number) {
  return Number.isSafeInteger(n) && Number.isFinite(new Date(n).valueOf());
}
function unique<T extends { id: string }>(rows: T[]) {
  const m = new Map(rows.map((r) => [r.id, r]));
  check(m.size === rows.length && rows.every((r) => r.id.trim()), 'duplicate or blank id');
  return m;
}
function valid(v: Version | undefined, at: Stamp, method: string) {
  return (
    v &&
    v.method === method &&
    v.source.trim() &&
    stamp(v.from) &&
    v.from <= at &&
    (v.until === undefined || (stamp(v.until) && at < v.until))
  );
}
const empty = () => ({ kg: 0, plasticG: 0, packs: 0 });
type Amount = ReturnType<typeof empty>;
function add(a: Amount, b: Amount, f = 1) {
  for (const k of ['kg', 'plasticG', 'packs'] as const) {
    check(Number.isFinite(b[k]) && b[k] >= 0, 'invalid amount');
    a[k] += b[k] * f;
    check(Number.isFinite(a[k]), 'overflow');
  }
}
export function calculate(data: Ledger, scope: Scope) {
  const threshold = data.minCycles ?? 3;
  check(Number.isSafeInteger(threshold) && threshold >= 1 && data.method.trim(), 'invalid method');
  check(
    stamp(scope.from) && stamp(scope.until) && scope.from < scope.until && stamp(data.asOf),
    'invalid period',
  );
  const factors = unique(data.factors),
    bases = unique(data.baselines),
    cycles = unique(data.cycles);
  unique(data.activities);
  const selected = new Set<string>(),
    closed = new Map<string, number>(),
    issues = new Set<string>();
  const allocated = empty(),
    reference = empty(),
    events = empty();
  const balance = new Map<number, number>();
  const book = (at: number, delta: number) => balance.set(at, (balance.get(at) ?? 0) + delta);
  let ml = 0;
  const matches = (c: Cycle) =>
    (['bottle', 'hotel', 'group', 'country', 'product'] as const).every(
      (k) => scope[k] === undefined || scope[k] === c[k],
    );
  const period = (at: number) => at >= scope.from && at < scope.until;
  const first = new Map<string, number>();
  for (const c of cycles.values()) {
    check(
      stamp(c.delivered) && c.delivered <= data.asOf && Number.isSafeInteger(c.ml) && c.ml > 0,
      'invalid delivery',
    );
    check(
      c.closed === undefined ||
        (stamp(c.closed) && c.closed >= c.delivered && c.closed <= data.asOf),
      'invalid closure',
    );
    first.set(c.bottle, Math.min(first.get(c.bottle) ?? Infinity, c.delivered));
    if (!matches(c)) continue;
    if (c.closed !== undefined && c.closed < scope.until)
      closed.set(c.bottle, (closed.get(c.bottle) ?? 0) + 1);
    if (!period(c.delivered)) continue;
    selected.add(c.id);
    ml += c.ml;
    check(Number.isSafeInteger(ml), 'volume overflow');
    for (const m of c.missing) issues.add(c.id + ':' + m);
    const b = c.baseline ? bases.get(c.baseline) : undefined;
    if (
      !b ||
      !valid(b, c.delivered, data.method) ||
      b.hotel !== c.hotel ||
      b.product !== c.product ||
      !b.equivalence.trim()
    ) {
      issues.add(c.id + ':baseline');
      continue;
    }
    add(
      reference,
      { kg: b.kgPerLitre, plasticG: b.plasticGPerLitre, packs: b.packsPerLitre },
      c.ml / 1000,
    );
    book(c.delivered, b.kgPerLitre * (c.ml / 1000));
  }

  const once = new Set<string>(),
    covered = new Set<string>();
  for (const a of data.activities) {
    check(
      stamp(a.at) && a.at <= data.asOf && Number.isFinite(a.quantity) && a.quantity >= 0,
      'invalid activity',
    );
    if (
      a.kind === 'bottle' ||
      a.kind === 'pump' ||
      a.kind === 'pumpEnd' ||
      a.kind === 'loss' ||
      a.kind === 'retirement'
    ) {
      const pump = a.kind === 'pump' || a.kind === 'pumpEnd';
      check(a.bottle && (!pump || a.pump), 'missing physical identity');
      const key = (a.kind === 'loss' ? 'retirement' : a.kind) + ':' + (pump ? a.pump : a.bottle);
      check(!once.has(key), 'double counted component');
      once.add(key);
      if (a.kind === 'bottle')
        check(first.get(a.bottle) === a.at, 'production must post on first delivery');
    }
    const targets = new Set<string>();
    let total = 0;
    const f = a.factor ? factors.get(a.factor) : undefined;
    for (const part of a.shares) {
      const c = cycles.get(part.cycle);
      check(
        c && (!a.bottle || a.bottle === c.bottle) && positive(part.fraction) && !targets.has(c.id),
        'invalid allocation',
      );
      targets.add(c.id);
      total += part.fraction;
      const inCohort = selected.has(c.id),
        inPeriod = matches(c) && period(a.at);
      if (!inCohort && !inPeriod) continue;
      if (!a.evidence.trim()) issues.add(a.id + ':evidence');
      if (a.kind === 'outbound' || a.kind === 'return') {
        const t = a.transport;
        if (
          !t ||
          !positive(t.km) ||
          !positive(t.payloadKg) ||
          !positive(t.capacityKg) ||
          t.payloadKg > t.capacityKg
        )
          issues.add(a.id + ':transport');
        else if (a.unit === 'tkm')
          check(
            Math.abs(a.quantity - (t.km * t.payloadKg) / 1000) < 1e-8,
            'transport work mismatch',
          );
      }
      if (
        !f ||
        !valid(f, a.at, data.method) ||
        !a.unit ||
        f.unit !== a.unit ||
        !Number.isFinite(f.kgPerUnit) ||
        f.kgPerUnit < 0
      ) {
        issues.add(a.id + ':factor');
        continue;
      }
      const impact = { kg: a.quantity * f.kgPerUnit, plasticG: a.plasticG, packs: a.packs };
      if (inPeriod) add(events, impact, part.fraction);
      if (inCohort) {
        covered.add(c.id + ':' + a.kind);
        add(allocated, impact, part.fraction);
        book(a.at, -impact.kg * part.fraction);
      }
    }
    check(Math.abs(total - 1) < 1e-10, 'shares must total one');
  }
  const bottles = new Set<string>();
  for (const id of selected) {
    const c = cycles.get(id)!;
    bottles.add(c.bottle);
    for (const k of [
      'pump',
      'fill',
      'energy',
      'water',
      'detergent',
      'outbound',
      'return',
      'crate',
      'packaging',
    ] as const) {
      if (!covered.has(id + ':' + k) && !c.exclusions[k]?.trim()) issues.add(id + ':' + k);
    }
    if (!covered.has(id + ':bottle') && !c.exclusions.bottle?.trim())
      issues.add(id + ':production allocation');
    if (!once.has('bottle:' + c.bottle)) issues.add(id + ':bottle');
  }
  // Use only deliveries whose entire following UTC month has elapsed at the report cutoff.
  const cutoff = Math.min(data.asOf + 1, scope.until);
  let due = 0,
    returned = 0;
  for (const id of selected) {
    const c = cycles.get(id)!;
    const d = new Date(c.delivered);
    d.setUTCDate(1);
    d.setUTCHours(0, 0, 0, 0);
    const start = d.setUTCMonth(d.getUTCMonth() + 1);
    const end = d.setUTCMonth(d.getUTCMonth() + 1);
    if (!Number.isFinite(end) || end > cutoff) continue;
    due++;
    if (c.closed !== undefined && c.closed >= start && c.closed < end) returned++;
  }
  const nextMonthReturns = { due, returned, percent: due ? (100 * returned) / due : null };
  let matureBottles = 0,
    completed = 0;
  for (const b of bottles) {
    const n = closed.get(b) ?? 0;
    completed += n;
    if (n >= threshold) matureBottles++;
  }
  const maturity = { bottles: bottles.size, matureBottles, completed, threshold };
  const info = {
    method: data.method,
    asOf: data.asOf,
    scope,
    ml,
    deliveries: selected.size,
    maturity,
    nextMonthReturns,
  };
  if (!selected.size && !issues.size)
    return { ...info, status: 'insufficient' as const, missing: ['no deliveries'] };
  if (issues.size) return { ...info, status: 'incomplete' as const, missing: [...issues].sort() };
  // First observed crossing, not a guarantee of lasting savings. Group simultaneous events.
  let running = 0,
    negative = false,
    crossing: number | null = null;
  for (const [at, n] of [...balance].sort(([a], [b]) => a - b)) {
    running += n;
    if (negative && running >= 0 && crossing === null) crossing = at;
    if (running < 0) negative = true;
  }
  const delta = reference.kg - allocated.kg;
  const result = {
    allocated,
    reference,
    events,
    kgPerLitre: allocated.kg / (ml / 1000),
    avoidedKg: delta,
    avoidedPercent: reference.kg > 0 ? (100 * delta) / reference.kg : null,
    avoidedPlasticG: reference.plasticG - allocated.plasticG,
    avoidedPacks: reference.packs - allocated.packs,
    firstRecoveryAt: crossing,
  };
  check(
    Object.values(result).every((v) => typeof v !== 'number' || Number.isFinite(v)),
    'result overflow',
  );
  // The passport is bottle-specific. A property report counts evidenced closures
  // across selected bottles, without dropping the cost of newcomers.
  const sufficient = completed >= threshold;
  return { ...info, status: sufficient ? ('eligible' as const) : ('collecting' as const), result };
}
export type Report = ReturnType<typeof calculate>;
// Only a bottle summary. Never include a hotel, factor, scope, source or missing-evidence key.
export function passport(r: Report, approved: boolean) {
  if (
    !approved ||
    r.scope.from !== 0 ||
    r.scope.until <= r.asOf ||
    Object.keys(r.scope).some((k) => !['from', 'until', 'bottle'].includes(k)) ||
    !r.scope.bottle ||
    r.status !== 'eligible'
  )
    return null;
  return {
    method: r.method,
    asOf: r.asOf,
    ml: r.ml,
    avoidedKg: r.result.avoidedKg,
    kgPerLitre: r.result.kgPerLitre,
  };
}
