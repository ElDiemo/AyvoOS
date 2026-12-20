import { facilityCodeSchema, facilityDetailSchema } from '@ayvo/types';
import { notFound } from 'next/navigation';
import { KindTile } from '@/components/hotels/customer-icons';
import { HotelsHeader } from '@/components/hotels/hotels-header';
import { Card, Notice } from '@/components/ui';
import { formatDateTimeCs } from '@/i18n/cs/format';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { apiGet } from '@/lib/api';
import { countryName } from '@/lib/customer-filter';
import { requirePermission, siteTimeZone } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * A facility (facilities:read, ADR 0053), in the owner's design: its own FC code and type (an
 * inactive type shown as such, never as a hotel), place, capacity and serving site. Read only.
 * Transport, economics and the portal are later steps, so their tabs and actions are not shown.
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
  const fact = (label: string, value: React.ReactNode, testId?: string) => (
    <div className="min-w-0">
      <dt className="text-sm text-stone-500">{label}</dt>
      <dd className="mt-1 font-semibold text-stone-900 wrap-anywhere" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
  return (
    <>
      <HotelsHeader
        layout="customers"
        tabs={false}
        active="list"
        title={
          <span className="flex items-center gap-4">
            <KindTile kind="FACILITY" large />
            <span className="min-w-0 wrap-anywhere">{f.name}</span>
          </span>
        }
        subtitle={
          <span>
            <span className="font-mono" data-testid="facility-code">
              {f.code}
            </span>{' '}
            · {a.city} · {countryName(a.countryCode)}
          </span>
        }
        back={{ href: '/hotels', label: ft.backToList }}
      />
      {!f.type.active && <Notice tone="warning">{ft.inactiveType}</Notice>}
      <Card>
        <h2 className="mb-5 text-lg font-semibold">{ft.placeHeading}</h2>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
          {fact(
            ft.type,
            f.type.active ? f.type.name : `${f.type.name} ${t.customers.inactiveType}`,
            'facility-type',
          )}
          {fact(
            ft.capacity,
            f.capacity !== null && f.capacityUnit
              ? ft.count(f.capacity, f.capacityUnit)
              : ft.noCapacity,
          )}
          {fact(ft.place, `${a.city} · ${countryName(a.countryCode)}`)}
          {fact(ft.site, `${f.fulfillmentSite.name} (${f.fulfillmentSite.code})`)}
          {fact(
            ft.address,
            `${a.addressLine1}${a.addressLine2 ? `, ${a.addressLine2}` : ''}, ${a.postalCode} ${a.city}, ${a.countryCode}`,
          )}
          {fact(ft.created, `${formatDateTimeCs(f.createdAt, timeZone)} · ${f.createdBy}`)}
        </dl>
      </Card>
    </>
  );
}
