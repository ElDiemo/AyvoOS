import { economicSettingsOverviewSchema, transportRouteSchema } from '@ayvo/types';
import { z } from 'zod';
import { FinanceHeader } from '@/components/finance/finance-header';
import { OfferQuoteForm } from '@/components/finance/offer-quote-form';
import { offerQuoteCs as t } from '@/i18n/cs/finance-offer-quote';
import { apiGet } from '@/lib/api';
import { requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19, doc 072): one offer calculation for one or more
 * hotels — no prospect, hotel, contract or invoice; finance:cost_rates_read (ADMIN). The serving
 * sites come from the existing zone routes; the calculation itself is Finance's (API).
 */
export default async function OfferQuotePage() {
  await requirePermission('finance:cost_rates_read');
  const [routes, economics] = await Promise.all([
    apiGet('admin/finance/transport-routes', z.array(transportRouteSchema)),
    // Nastavení ekonomiky (ADR 0052 rev. 3): the programmes in force and the values the
    // calculation reads by itself (shown as hints; the API resolves them again).
    // A Finance unit without Nastavení ekonomiky (deployed before it, or rolled back) answers
    // 404: the calculation then works as before, with typed values only — never a broken page.
    apiGet('admin/finance/economic-settings', economicSettingsOverviewSchema).catch(() => null),
  ]);
  const settings = !economics
    ? undefined
    : {
        programs: economics.programs
          .filter((p) => p.current)
          .map((p) => ({
            code: p.code,
            label: p.current!.program.label,
            positions: p.current!.program.products.length,
          })),
        values: Object.fromEntries(
          economics.rows
            .filter((r) => r.resolved !== null)
            .map((r) => [r.key, { value: r.resolved!, unit: r.unit }]),
        ),
      };
  const sites = [
    ...new Set(
      routes
        .filter((r) => r.scope === 'ZONE')
        .map((r) => r.siteCode)
        .filter((s): s is string => !!s),
    ),
  ].sort();
  return (
    <>
      <FinanceHeader active="offerQuote" title={t.title} subtitle={t.subtitle} />
      <OfferQuoteForm sites={sites} settings={settings} />
    </>
  );
}
