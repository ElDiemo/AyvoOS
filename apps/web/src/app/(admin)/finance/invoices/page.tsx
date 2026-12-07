import { invoiceSummarySchema } from '@ayvo/types';
import Link from 'next/link';
import { z } from 'zod';
import { FinanceHeader } from '@/components/finance/finance-header';
import { filterInvoices, parseInvoiceFilter } from '@/components/finance/invoice-filter';
import { InvoiceList } from '@/components/finance/invoice-list';
import { buttonClass, Card, Notice } from '@/components/ui';
import { financeCs } from '@/i18n/cs/finance';
import { apiGet } from '@/lib/api';
import { hasPermission, requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';
const t = financeCs.invoices;

/**
 * Faktury (N3A-2b, doc 040 §9; a view of Faktury hotelům, doc 042): the list; TEST invoices only
 * (no live issuing exists).
 */
export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ hotel?: string; state?: string; currency?: string }>;
}) {
  const me = await requirePermission('finance:invoices_read');
  // Links only where the user may go (review FIN90-R3): issuing also reads the agreements.
  const canBilling = hasPermission(me, 'finance:billing_read');
  const canIssue = hasPermission(me, 'finance:invoices_test') && canBilling;
  // From a hotel's card: all its invoices. Anything else in the address is the whole list.
  const params = await searchParams;
  const parsed = z.uuid().safeParse(params.hotel);
  const hotelId = parsed.success ? parsed.data : undefined;
  // From the Finance overview's tiles: a filter of the whole (never paged) list, see invoice-filter.
  const filter = parseInvoiceFilter(params);
  const filtered = Boolean(filter.state || filter.currency);
  const all = await apiGet(
    'admin/finance/invoices',
    z.array(invoiceSummarySchema),
    hotelId ? { hotelId } : {},
  );
  const invoices = filterInvoices(all, filter);
  return (
    <>
      <FinanceHeader
        active="invoices"
        view="invoices"
        title={t.title}
        subtitle={t.subtitle}
        actions={
          canIssue ? (
            <>
              <Link
                href="/finance/invoices/run"
                className={buttonClass.secondary}
                data-testid="invoice-run"
              >
                {t.run.open}
              </Link>
              <Link
                href="/finance/invoices/new"
                className={buttonClass.primary}
                data-testid="invoice-new"
              >
                {t.create}
              </Link>
            </>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-4">
        <Notice tone="warning">{t.testOnly}</Notice>
        {hotelId && (
          <p className="text-sm" data-testid="invoices-of-hotel">
            {t.ofHotel}{' '}
            <Link href="/finance/invoices" className="underline">
              {t.allOfCompany}
            </Link>
          </p>
        )}
        {filtered && (
          <p className="text-sm" data-testid="invoices-filter">
            <span className="font-medium">{t.filtered(filter.state, filter.currency)}</span>{' '}
            <Link
              href={hotelId ? `/finance/invoices?hotel=${hotelId}` : '/finance/invoices'}
              className="underline"
              data-testid="invoices-filter-clear"
            >
              {t.allOfCompany}
            </Link>
          </p>
        )}
        <Card testId="invoices">
          {invoices.length === 0 && filtered && all.length > 0 ? (
            <p className="py-2 text-sm text-stone-600" data-testid="invoices-filter-empty">
              {t.filteredEmpty}
            </p>
          ) : invoices.length === 0 ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 text-sm text-stone-600">
              <span>{t.empty}</span>
              {canBilling ? (
                <Link
                  href="/finance/billing"
                  className="underline"
                  data-testid="invoices-to-billing"
                >
                  {t.emptyToBilling}
                </Link>
              ) : (
                <span data-testid="invoices-from-agreements">{t.emptyFromAgreements}</span>
              )}
            </div>
          ) : (
            <InvoiceList invoices={invoices} />
          )}
        </Card>
      </div>
    </>
  );
}
