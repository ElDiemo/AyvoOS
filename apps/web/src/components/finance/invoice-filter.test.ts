import type { InvoiceSummary } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { filterInvoices, invoiceFilterHref, parseInvoiceFilter } from './invoice-filter';

const invoice = (
  number: string,
  over: {
    currency?: string;
    status?: 'VALID' | 'CANCELLED';
    state?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
    remaining?: string;
    overdue?: boolean;
  },
) =>
  ({
    number,
    currency: over.currency ?? 'CZK',
    status: over.status ?? 'VALID',
    paymentState: {
      state: over.state ?? 'UNPAID',
      paid: '0.00',
      remaining: over.remaining ?? '100.00',
      overdue: over.overdue ?? false,
    },
  }) as InvoiceSummary;

const all = [
  invoice('T2026-00001', { overdue: true }),
  invoice('T2026-00002', {}),
  invoice('T2026-00003', { state: 'PARTIALLY_PAID', remaining: '40.00', overdue: true }),
  invoice('T2026-00004', { state: 'PAID', remaining: '0.00' }),
  invoice('T2026-00005', { status: 'CANCELLED', remaining: '0.00' }),
  invoice('T2026-00006', { currency: 'EUR', overdue: true }),
];
const numbers = (list: InvoiceSummary[]) => list.map((i) => i.number);

describe('invoice filter of the Finance overview tiles', () => {
  it('without a filter keeps every invoice', () => {
    expect(filterInvoices(all, {})).toHaveLength(all.length);
  });
  it('open = valid with a remaining amount, partial payments included, in the currency', () => {
    expect(numbers(filterInvoices(all, { state: 'open', currency: 'CZK' }))).toEqual([
      'T2026-00001',
      'T2026-00002',
      'T2026-00003',
    ]);
  });
  it('overdue = open and past due, never paid or cancelled', () => {
    expect(numbers(filterInvoices(all, { state: 'overdue', currency: 'CZK' }))).toEqual([
      'T2026-00001',
      'T2026-00003',
    ]);
    expect(numbers(filterInvoices(all, { state: 'overdue', currency: 'EUR' }))).toEqual([
      'T2026-00006',
    ]);
  });
  it('reads only known values from the address', () => {
    expect(parseInvoiceFilter({ state: 'overdue', currency: 'EUR' })).toEqual({
      state: 'overdue',
      currency: 'EUR',
    });
    expect(parseInvoiceFilter({ state: 'paid', currency: 'eur;x' })).toEqual({});
    expect(parseInvoiceFilter({ state: ['open', 'overdue'] })).toEqual({});
  });
  it('builds the tile links', () => {
    expect(invoiceFilterHref({ state: 'open', currency: 'CZK' })).toBe(
      '/finance/invoices?state=open&currency=CZK',
    );
    expect(invoiceFilterHref({})).toBe('/finance/invoices');
  });
});
