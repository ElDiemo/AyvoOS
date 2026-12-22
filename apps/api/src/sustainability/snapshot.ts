import { createHash } from 'node:crypto';
import { calculate, type Ledger, type Scope } from './impact.js';

const engine = 'ayvo-esg-dev-v0.1.1';
// Authorised server code supplies the complete ledger, including shared activity rows.
// Keep the original decimal strings, source versions and allocation revisions in the audit manifest.
export function snapshot(
  data: Ledger,
  scope: Scope,
  manifest: Record<string, string>,
  authorId: string,
) {
  if (
    !authorId.trim() ||
    !Object.keys(manifest).length ||
    Object.values(manifest).some((x) => !x.trim())
  )
    throw new Error('incomplete manifest');
  const report = calculate(data, scope);
  const payload = JSON.stringify({ data, scope, manifest, engine });
  const hash = createHash('sha256').update(payload).digest('hex');
  return {
    methodId: data.method,
    authorId,
    engine,
    scope: { ...scope },
    periodStart: new Date(scope.from),
    periodEnd: new Date(scope.until),
    asOf: new Date(data.asOf),
    inputs: { payload, hash },
    result: {
      maturity: report.maturity,
      nextMonthReturns: report.nextMonthReturns,
      ...('missing' in report
        ? { status: report.status }
        : {
            ...report.result,
            status: report.status,
            ml: report.ml,
            deliveries: report.deliveries,
          }),
    },
    missing: 'missing' in report ? report.missing : [],
  };
}
// Internal only. The checksum detects accidental changes, not malicious tampering.
export function replay(inputs: { payload: string; hash: string }) {
  if (createHash('sha256').update(inputs.payload).digest('hex') !== inputs.hash)
    throw new Error('snapshot mismatch');
  const saved = JSON.parse(inputs.payload) as { engine: string; data: Ledger; scope: Scope };
  if (saved.engine !== engine) throw new Error('engine mismatch');
  return calculate(saved.data, saved.scope);
}
