import type { PortalDeliveries, PortalHotel } from '@ayvo/types';
import Link from 'next/link';
import { getT } from '@/i18n/server';
import { label, OrderWhen, StatePill, summarize, surface } from './delivery-summary';

/** At most this many hotels' nearest orders in the summary; the cards below show every hotel. */
const SHOWN = 5;

/**
 * "Moje hotely" for an account with several hotels: how many hotels its grants give and the
 * nearest current order of each, soonest first, each leading to that hotel's deliveries. Built
 * only from the per-hotel answers the page already has (no other read); a hotel whose deliveries
 * could not be read is named as such, never left out silently. Only the session's own hotels.
 */
export async function HotelsSummary({
  hotels,
  deliveries,
  today,
}: {
  hotels: readonly PortalHotel[];
  deliveries: ReadonlyMap<string, PortalDeliveries | null>;
  today: string;
}) {
  const L = await getT();
  const t = L.summary;
  if (hotels.length < 2) return null;
  const unavailable = hotels.filter((h) => !deliveries.get(h.id));
  const withOrder = hotels
    .map((hotel) => {
      const d = deliveries.get(hotel.id);
      return d ? { hotel, current: summarize(d).current } : null;
    })
    .filter((x) => x !== null && x.current !== null) as {
    hotel: PortalHotel;
    current: NonNullable<ReturnType<typeof summarize>['current']>;
  }[];
  // On the way first (the carrier has it), then by the planned ship day.
  withOrder.sort(
    (a, b) =>
      Number(b.current.state === 'IN_TRANSIT') - Number(a.current.state === 'IN_TRANSIT') ||
      a.current.shipDate.localeCompare(b.current.shipDate),
  );
  const read = hotels.length - unavailable.length;
  const without = read - withOrder.length;
  return (
    <section
      className={`flex flex-col gap-4 p-5 sm:p-6 ${surface}`}
      aria-labelledby="hotels-summary"
      data-testid="home-summary"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="hotels-summary" className="text-lg font-semibold tracking-tight text-stone-900">
          {t.title}
        </h2>
        <span className="text-sm text-stone-600" data-testid="home-summary-count">
          {t.count(hotels.length)}
        </span>
      </div>
      {/* Nothing read: only the unavailability below, never "no order". */}
      {read > 0 && (
        <div className="flex flex-col gap-2">
          <span className={label}>{t.orders}</span>
          {withOrder.length === 0 ? (
            <p className="text-sm text-stone-500" data-testid="home-summary-none">
              {unavailable.length > 0 ? t.noOrdersOfRead(read) : t.noOrders}
            </p>
          ) : (
            <ul className="divide-y divide-stone-100" data-testid="home-summary-orders">
              {withOrder.slice(0, SHOWN).map(({ hotel, current }) => (
                <li
                  key={hotel.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium break-words text-stone-900">{hotel.name}</span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                      <StatePill state={current.state} />
                      <OrderWhen d={current} today={today} />
                    </span>
                  </div>
                  <Link
                    href={`/hotels/${hotel.id}/deliveries`}
                    className="inline-flex h-10 shrink-0 items-center self-start rounded-lg px-2 text-sm font-medium text-emerald-800 underline-offset-4 hover:text-emerald-950 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 sm:self-auto"
                    aria-label={`${t.open}: ${hotel.name}`}
                  >
                    {t.open}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {withOrder.length > SHOWN && (
            <p className="text-xs text-stone-500">{t.moreHotels(withOrder.length - SHOWN)}</p>
          )}
          <p className="text-xs text-stone-500">
            {withOrder.length > 0 && t.ordersNote}
            {without > 0 && withOrder.length > 0 && (
              <span data-testid="home-summary-without">
                {withOrder.length > 0 && ' '}
                {t.withoutOrder(without)}.
              </span>
            )}
          </p>
        </div>
      )}
      {unavailable.length > 0 && (
        <p
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"
          role="status"
          data-testid="home-summary-unavailable"
        >
          {t.unavailable(unavailable.length)} {unavailable.map((h) => h.name).join(', ')}
        </p>
      )}
    </section>
  );
}
