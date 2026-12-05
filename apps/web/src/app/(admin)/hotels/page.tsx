import { hotelSummarySchema, type HotelSummary } from '@ayvo/types';
import Link from 'next/link';
import { z } from 'zod';
import { RowValue } from '@/components/catalog/catalog-header';
import { HotelsHeader } from '@/components/hotels/hotels-header';
import { RowActions, type RowAction } from '@/components/row-actions';
import { buttonClass, Card, EmptyState } from '@/components/ui';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { rowActionsCs } from '@/i18n/cs/row-actions';
import { apiGet } from '@/lib/api';
import { currentUser, hasPermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

const cols =
  'md:grid-cols-[minmax(0,1.5fr)_6rem_minmax(0,1fr)_3.5rem_minmax(0,1fr)_9.5rem] md:items-center';

/**
 * Hotely (doc 028): every hotel with its city, country and serving site, one row each. "Přidat
 * akci" offers exactly what the hotel's detail offers, with its rules: a new order (orders:manage)
 * and the plan / orders sections (orders:read) only at the hotel's serving site (doc 022);
 * otherwise the menu says why.
 */
export default async function HotelsPage() {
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
        title={t.title}
        subtitle={t.subtitle}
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
          <>
            <div
              aria-hidden="true"
              className={`hidden gap-x-4 border-b border-stone-200 pb-2 text-xs font-medium uppercase tracking-wide text-stone-500 md:grid ${cols}`}
            >
              <span>{t.columns.name}</span>
              <span>{t.columns.code}</span>
              <span>{t.columns.city}</span>
              <span>{t.columns.country}</span>
              <span>{t.columns.site}</span>
              <span className="text-right">{rowActionsCs.column}</span>
            </div>
            <ul data-testid="hotels">
              {hotels.map((h) => {
                const { actions, note } = actionsOf(h);
                return (
                  <li
                    key={h.code}
                    data-testid={`hotel-${h.code}`}
                    className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-t border-stone-100 py-2.5 text-sm first:border-t-0 focus-within:bg-stone-50 ${cols}`}
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/hotels/${h.code}`}
                        className="font-medium underline-offset-2 wrap-anywhere hover:underline"
                        data-testid="hotel-name"
                      >
                        {h.name}
                      </Link>
                      <p className="text-xs text-stone-500 wrap-anywhere md:hidden">
                        <span className="font-mono">{h.code}</span> · {h.city}, {h.countryCode}
                      </p>
                    </div>
                    <span className="hidden font-mono md:block">{h.code}</span>
                    <span className="hidden wrap-anywhere md:block">{h.city}</span>
                    <span className="hidden md:block">{h.countryCode}</span>
                    <div className="col-start-1 row-start-2 md:col-start-auto md:row-start-auto">
                      <RowValue label={t.columns.site}>
                        {h.fulfillmentSite.name} ({h.fulfillmentSite.code})
                      </RowValue>
                    </div>
                    <div className="col-start-2 row-span-2 row-start-1 justify-self-end md:col-start-auto md:row-span-1 md:row-start-auto">
                      <RowActions
                        record={h.name}
                        actions={actions}
                        note={note}
                        testId={`hotel-actions-${h.code}`}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>
    </>
  );
}
