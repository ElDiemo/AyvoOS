import {
  facilitySummarySchema,
  facilityTypeSchema,
  hotelSummarySchema,
  type HotelSummary,
} from '@ayvo/types';
import Link from 'next/link';
import { z } from 'zod';
import { CustomersList, type CustomerRow } from '@/components/hotels/customers-list';
import { HotelsHeader } from '@/components/hotels/hotels-header';
import type { RowAction } from '@/components/row-actions';
import { buttonClass, Card, EmptyState } from '@/components/ui';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { apiGet } from '@/lib/api';
import {
  CUSTOMER_TYPE_HOTEL,
  facilityItem,
  hotelItem,
  type TypeOption,
} from '@/lib/customer-filter';
import { hasPermission, requireAnyPermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Zákazníci (owner 2026-12-19, revize-3; ADR 0053): one filterable list from two sources, each
 * loaded only with its own permission. Hotels need hotels:read; facilities and the active types
 * need facilities:read. Nothing of a source the user may not read is requested, counted or offered
 * as a filter. Hotel rows keep their actions (doc 028): a new order (orders:manage) and the plan /
 * orders sections (orders:read) only at the hotel's serving site (doc 022); otherwise the menu says
 * why. Facility rows offer their detail only, because orders and transport are later steps.
 */
export default async function HotelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireAnyPermission(['hotels:read', 'facilities:read']);
  const readHotels = hasPermission(me, 'hotels:read');
  const readFacilities = hasPermission(me, 'facilities:read');
  const [hotels, facilities, activeTypes] = await Promise.all([
    readHotels ? apiGet('admin/hotels', z.array(hotelSummarySchema)) : [],
    readFacilities ? apiGet('admin/facilities', z.array(facilitySummarySchema)) : [],
    readFacilities ? apiGet('admin/facility-types/active', z.array(facilityTypeSchema)) : [],
  ]);
  const active = me.sites.find((s) => s.id === me.activeSiteId) ?? null;
  const canRead = hasPermission(me, 'orders:read');
  const canOrder = hasPermission(me, 'orders:manage');
  const r = t.rowActions;
  const actionsOf = (h: HotelSummary) => {
    const servedHere = active?.code === h.fulfillmentSite.code;
    const actions: RowAction[] = [];
    if (servedHere && canOrder)
      actions.push({
        key: 'new-order',
        label: r.newOrder,
        href: `/dispatch/orders/new?hotel=${h.code}`,
      });
    if (servedHere && canRead)
      actions.push(
        { key: 'plan', label: r.plan, href: `/hotels/${h.code}#plan` },
        { key: 'orders', label: r.orders, href: `/hotels/${h.code}#objednavky` },
      );
    actions.push({ key: 'detail', label: r.detail, href: `/hotels/${h.code}` });
    const note = !canRead
      ? r.noOrders
      : !servedHere
        ? r.otherSite(h.fulfillmentSite.name)
        : undefined;
    return { actions, note };
  };
  const rows: CustomerRow[] = [
    ...hotels.map((h) => ({ item: hotelItem(h, t.customers.typeHotel), ...actionsOf(h) })),
    ...facilities.map((f) => ({
      item: facilityItem(f),
      actions: [{ key: 'detail', label: r.detail, href: `/hotels/facilities/${f.code}` }],
    })),
  ].sort((a, b) => a.item.name.localeCompare(b.item.name, 'cs'));
  // Selectable types: Hotel only for whoever reads hotels; active facility types (also empty).
  const types: TypeOption[] = [
    ...(readHotels ? [{ value: CUSTOMER_TYPE_HOTEL, label: t.customers.typeHotel }] : []),
    ...activeTypes.map((x) => ({ value: x.id, label: x.name })),
  ];
  const canAdd =
    hasPermission(me, 'hotels:manage') ||
    (hasPermission(me, 'facilities:manage') && readFacilities);
  const actions = canAdd && (
    <>
      {hasPermission(me, 'hotels:manage') && (
        <Link href="/hotels/new" className={buttonClass.primary}>
          {t.newHotel}
        </Link>
      )}
      {hasPermission(me, 'facilities:manage') && readFacilities && (
        <Link href="/hotels/facilities/new" className={buttonClass.secondary}>
          {t.facilities.newFacility}
        </Link>
      )}
    </>
  );
  return (
    <>
      <HotelsHeader
        active="list"
        title={t.customers.title}
        subtitle={t.customers.subtitle}
        actions={actions}
      />
      <Card>
        {rows.length === 0 ? (
          <EmptyState>{readHotels && !readFacilities ? t.empty : t.customers.empty}</EmptyState>
        ) : (
          <CustomersList
            userId={me.user.id}
            rows={rows}
            types={types}
            initial={Object.fromEntries(
              Object.entries(await searchParams).filter(
                (e): e is [string, string] => typeof e[1] === 'string',
              ),
            )}
          />
        )}
      </Card>
    </>
  );
}
