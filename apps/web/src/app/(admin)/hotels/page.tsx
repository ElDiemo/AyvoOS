import { hotelSummarySchema, type HotelSummary } from '@ayvo/types';
import Link from 'next/link';
import { z } from 'zod';
import { CustomersList } from '@/components/hotels/customers-list';
import { HotelsHeader } from '@/components/hotels/hotels-header';
import type { RowAction } from '@/components/row-actions';
import { buttonClass, Card, EmptyState } from '@/components/ui';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { apiGet } from '@/lib/api';
import { currentUser, hasPermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Zákazníci (owner 2026-12-19, revize-3): the one filterable list, today of type Hotel only —
 * filtered in the browser over this same list (no further API call). Hotely (doc 028): every
 * hotel with its city, country and serving site, one row each. "Přidat akci" offers exactly what the hotel's detail offers, with its rules: a new order (orders:manage)
 * and the plan / orders sections (orders:read) only at the hotel's serving site (doc 022);
 * otherwise the menu says why.
 */
export default async function HotelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [me, hotels] = await Promise.all([
    currentUser(),
    apiGet('admin/hotels', z.array(hotelSummarySchema)),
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
  return (
    <>
      <HotelsHeader
        active="list"
        title={t.customers.title}
        subtitle={t.customers.subtitle}
        actions={
          hasPermission(me, 'hotels:manage') && (
            <Link href="/hotels/new" className={buttonClass.primary}>
              {t.newHotel}
            </Link>
          )
        }
      />
      <Card>
        {hotels.length === 0 ? (
          <EmptyState>{t.empty}</EmptyState>
        ) : (
          <CustomersList
            userId={me.user.id}
            rows={hotels.map((h) => ({ hotel: h, ...actionsOf(h) }))}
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
