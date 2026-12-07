import type { InvoiceSummary } from '@ayvo/types';

/**
 * The Finance overview's "K úhradě" / "Po splatnosti" tiles open Faktury with this filter
 * (`?state=open|overdue&currency=CZK`). It only selects from the whole list by what the server
 * already derived for each invoice (`status`, `paymentState`), with the overview's meaning
 * (doc 042 §3a): open = a valid invoice with a remaining amount (unpaid or partially paid);
 * overdue = open and `paymentState.overdue` (due before today in Prague). Nothing is recomputed.
 */
export type InvoiceStateFilter = 'open' | 'overdue';
export type InvoiceFilter = { state?: InvoiceStateFilter; currency?: string };

export function parseInvoiceFilter(params: {
  state?: string | string[];
  currency?: string | string[];
}): InvoiceFilter {
  const state = params.state === 'open' || params.state === 'overdue' ? params.state : undefined;
  const currency =
    typeof params.currency === 'string' && /^[A-Z]{3}$/.test(params.currency)
      ? params.currency
      : undefined;
  return { ...(state ? { state } : {}), ...(currency ? { currency } : {}) };
}

/** A decimal string with two places ("12.50", "0.00"): its sign without a float. */
const positive = (amount: string) => !amount.startsWith('-') && /[1-9]/.test(amount);

export function filterInvoices(
  invoices: readonly InvoiceSummary[],
  filter: InvoiceFilter,
): InvoiceSummary[] {
  return invoices.filter((i) => {
    if (filter.currency && i.currency !== filter.currency) return false;
    if (!filter.state) return true;
    const open = i.status === 'VALID' && positive(i.paymentState.remaining);
    return filter.state === 'open' ? open : open && i.paymentState.overdue;
  });
}

export function invoiceFilterHref(filter: InvoiceFilter): string {
  const q = new URLSearchParams();
  if (filter.state) q.set('state', filter.state);
  if (filter.currency) q.set('currency', filter.currency);
  const s = q.toString();
  return s ? `/finance/invoices?${s}` : '/finance/invoices';
}
