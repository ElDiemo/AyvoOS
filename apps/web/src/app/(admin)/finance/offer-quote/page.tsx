import { transportRouteSchema } from '@ayvo/types';
import { z } from 'zod';
import { FinanceHeader } from '@/components/finance/finance-header';
import { OfferQuoteForm } from '@/components/finance/offer-quote-form';
import { offerQuoteCs as t } from '@/i18n/cs/finance-offer-quote';
import { apiGet } from '@/lib/api';
import { requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19): a standalone internal page — no prospect, hotel,
 * contract or invoice; finance:cost_rates_read (ADMIN), as Akvizice and Výsledek AYVO. Countries
 * and sites come from the existing zone routes; the calculation itself is Finance's.
 */
export default async function OfferQuotePage() {
  await requirePermission('finance:cost_rates_read');
  const routes = await apiGet('admin/finance/transport-routes', z.array(transportRouteSchema));
  const zone = routes.filter((r) => r.scope === 'ZONE');
  const countries = [
    ...new Set(zone.map((r) => r.countryCode).filter((c): c is string => !!c)),
  ].sort();
  const sites = [...new Set(zone.map((r) => r.siteCode).filter((s): s is string => !!s))].sort();
  return (
    <>
      <FinanceHeader active="offerQuote" title={t.title} subtitle={t.subtitle} />
      <OfferQuoteForm countries={countries} sites={sites} />
    </>
  );
}
