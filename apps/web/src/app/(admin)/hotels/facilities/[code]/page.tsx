import { facilityCodeSchema, facilityDetailSchema } from '@ayvo/types';
import { notFound } from 'next/navigation';
import { HotelsHeader } from '@/components/hotels/hotels-header';
import { Card, Field, FieldList, Notice } from '@/components/ui';
import { formatDateTimeCs } from '@/i18n/cs/format';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { apiGet } from '@/lib/api';
import { requirePermission, siteTimeZone } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * A facility (facilities:read, ADR 0053): read only, its own FC code and type (an inactive type
 * shown as such, never as a hotel). No actions yet: orders, transport, the portal and Finance are
 * later steps, so nothing that does not work is offered.
 */
export default async function FacilityPage({ params }: { params: Promise<{ code: string }> }) {
  await requirePermission('facilities:read');
  const { code } = await params;
  if (!facilityCodeSchema.safeParse(code).success) notFound();
  const [f, timeZone] = await Promise.all([
    apiGet(`admin/facilities/${code}`, facilityDetailSchema),
    siteTimeZone(),
  ]);
  const ft = t.facilities;
  const a = f.address;
  return (
    <>
      <HotelsHeader
        active="list"
        title={f.name}
        subtitle={ft.detailSubtitle}
        back={{ href: '/hotels', label: t.customers.title }}
      />
      {!f.type.active && <Notice tone="warning">{ft.inactiveType}</Notice>}
      <Card>
        <FieldList>
          <Field label={t.columns.code}>
            <span className="font-mono" data-testid="facility-code">
              {f.code}
            </span>
          </Field>
          <Field label={ft.type}>
            <span data-testid="facility-type">
              {f.type.active ? f.type.name : `${f.type.name} ${t.customers.inactiveType}`}
            </span>
          </Field>
          <Field label={ft.address}>
            {a.addressLine1}
            {a.addressLine2 && `, ${a.addressLine2}`}, {a.postalCode} {a.city}, {a.countryCode}
          </Field>
          <Field label={ft.site}>
            {f.fulfillmentSite.name} ({f.fulfillmentSite.code})
          </Field>
          <Field label={ft.capacity}>
            {f.capacity !== null && f.capacityUnit
              ? `${f.capacity} ${ft.units[f.capacityUnit]}`
              : ft.noCapacity}
          </Field>
          <Field label={ft.createdAt}>{formatDateTimeCs(f.createdAt, timeZone)}</Field>
          <Field label={ft.createdBy}>{f.createdBy}</Field>
        </FieldList>
      </Card>
    </>
  );
}
