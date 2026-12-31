import PDFDocument from 'pdfkit';
import { calculate, type Ledger, type Scope, type Report } from './impact.js';

export function calendar(
  data: Ledger,
  scope: Omit<Scope, 'from' | 'until'>,
  year: number,
  month?: number,
) {
  if (
    !Number.isInteger(year) ||
    year < 1000 ||
    year > 9999 ||
    (month !== undefined && (!Number.isInteger(month) || month < 1 || month > 12))
  )
    throw new Error('invalid calendar');
  const from = Date.UTC(year, (month ?? 1) - 1, 1);
  return calculate(data, { ...scope, from, until: Date.UTC(year, month ?? 12, 1) });
}
// Internal draft exports. No identifiers, event details or customer data.
function rows(r: Report): [string, string | number][] {
  const pairs: [string, string | number][] = [
    ['Status', r.status],
    ['As of UTC', new Date(r.asOf).toISOString()],
    ['From UTC', new Date(r.scope.from).toISOString()],
    ['Until UTC (exclusive)', new Date(r.scope.until).toISOString()],
    ['Delivered ml', r.ml],
    ['Bottle deliveries', r.deliveries],
    ['Bottles meeting the cycle threshold', r.maturity.matureBottles],
    ['Distinct bottles', r.maturity.bottles],
    ['Deliveries with full following UTC month', r.nextMonthReturns.due],
    ['Returned in that month', r.nextMonthReturns.returned],
    ['Next month return percent', r.nextMonthReturns.percent ?? 'N/A'],
  ];
  if ('missing' in r) {
    pairs.push(['Missing inputs', r.missing.length]);
    return pairs;
  }
  const x = r.result;
  pairs.push(
    ['Activity period kg CO2e (separate)', x.events.kg],
    ['Allocated kg CO2e', x.allocated.kg],
    ['Reference kg CO2e', x.reference.kg],
    ['kg CO2e per litre', x.kgPerLitre],
    ['Difference kg CO2e', x.avoidedKg],
    ['Difference percent', x.avoidedPercent ?? 'N/A'],
    ['Plastic difference g', x.avoidedPlasticG],
    ['Disposable pack difference (estimate)', x.avoidedPacks],
    [
      'First recovery in cohort',
      x.firstRecoveryAt === null ? 'N/A' : new Date(x.firstRecoveryAt).toISOString(),
    ],
  );
  return pairs;
}
export function csv(r: Report) {
  return (
    [['AYVO INTERNAL DRAFT', 'Value'], ['Method ID', 'ID ' + r.method], ...rows(r)]
      .map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(','))
      .join('\r\n') + '\r\n'
  );
}
export function pdf(r: Report): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 52 });
    const chunks: Buffer[] = [];
    doc.on('data', (b: Buffer) => chunks.push(b));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(20).text('AYVO    /    ESG').moveDown();
    doc.fontSize(12).text('INTERNAL DRAFT    /    Not for publication').moveDown();
    doc
      .fontSize(10)
      .text('Method ID: ' + r.method)
      .moveDown();
    for (const [key, value] of rows(r)) doc.text(key + '     ' + value).moveDown(0.55);
    doc
      .moveDown()
      .text(
        'Difference = reference minus AYVO. Activity and allocated figures must never be added.',
      );
    doc.end();
  });
}
