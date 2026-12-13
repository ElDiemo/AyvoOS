import {
  commissionTermsSchema,
  prospectCodeSchema,
  prospectDetailSchema,
  transportRateSchema,
} from '@ayvo/types';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Notice } from '@/components/ui';
import { AcquisitionCalculation } from '@/components/sales/acquisition-calculation';
import { SalesHeader } from '@/components/sales/sales-header';
import { calculationCs as t } from '@/i18n/cs/sales-calculation';
import { apiGet } from '@/lib/api';
import { currentUser, hasPermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Obchod → Akvizice → zájemce → Interní kalkulace (first cut): read only, nothing stored, no hotel,
 * no contract. The prospect is read through the sales scope (another salesperson's is a 404);
 * Finance computes the preview from its default price list and zone default routes, which needs
 * finance:cost_rates_read (ADMIN today) — no permission is widened here. The commission rate comes
 * from the owner's terms when the viewer may read them, else it is typed.
 */
export default async function CalculationPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!prospectCodeSchema.safeParse(code).success) notFound();
  const [me, p] = await Promise.all([
    currentUser(),
    apiGet(`admin/sales/prospects/${code}`, prospectDetailSchema),
  ]);
  const header = (
    <SalesHeader
      active="prospects"
      title={`${t.title} · ${p.name}`}
      subtitle={t.subtitle}
      back={{ href: `/sales/prospects/${p.code}`, label: p.name }}
    />
  );
  if (!hasPermission(me, 'finance:cost_rates_read'))
    return (
      <>
        {header}
        <Notice tone="info">{t.noAccess}</Notice>
      </>
    );
  const rates = await apiGet('admin/finance/transport-rates', z.array(transportRateSchema));
  const terms = hasPermission(me, 'sales:commission_terms_manage')
    ? await apiGet('admin/sales/commission-terms', commissionTermsSchema, {
        salesperson: p.owner.id,
      })
    : p.owner.id === me.user.id && hasPermission(me, 'sales:work')
      ? await apiGet('admin/sales/commission-terms/mine', commissionTermsSchema)
      : null;
  const month = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Prague',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);
  return (
    <>
      {header}
      <AcquisitionCalculation
        d={{
          month,
          currency: 'CZK',
          rooms: p.roomsEstimate,
          countryCode: p.countryCode,
          postalCode: p.postalCode ?? '',
          sites: [...new Set(rates.map((r) => r.siteCode))].sort(),
          termsPercent: terms?.valid?.initialRate ?? null,
        }}
      />
    </>
  );
}
