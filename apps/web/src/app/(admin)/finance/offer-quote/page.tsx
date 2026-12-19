import { FinanceHeader } from '@/components/finance/finance-header';
import { OfferQuoteForm } from '@/components/finance/offer-quote-form';
import { offerQuoteCs as t } from '@/i18n/cs/finance-offer-quote';
import { requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19, doc 072): one offer calculation for one or more
 * hotels — no prospect, hotel, contract or invoice; finance:cost_rates_read (ADMIN). The
 * calculation itself is Finance's (API); this page only collects the inputs and shows the result.
 */
export default async function OfferQuotePage() {
  await requirePermission('finance:cost_rates_read');
  return (
    <>
      <FinanceHeader active="offerQuote" title={t.title} subtitle={t.subtitle} />
      <OfferQuoteForm />
    </>
  );
}
