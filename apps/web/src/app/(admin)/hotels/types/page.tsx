import { facilitySummarySchema, facilityTypeSchema, hotelSummarySchema } from '@ayvo/types';
import Link from 'next/link';
import { z } from 'zod';
import { HotelIcon, PlusIcon } from '@/components/hotels/customer-icons';
import { FacilityTypesManager } from '@/components/hotels/facility-types-manager';
import { HotelsHeader } from '@/components/hotels/hotels-header';
import { buttonClass } from '@/components/ui';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { apiGet } from '@/lib/api';
import { hasPermission, requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Typy zařízení (facilities:types_manage, ADMIN only for now; ADR 0053), in the owner's design.
 * The number of places and "Zobrazit místa" appear only for whoever may read those places: Hotel
 * with hotels:read (built in, never a type row), facility types with facilities:read.
 */
export default async function FacilityTypesPage() {
  const me = await requirePermission('facilities:types_manage');
  const readHotels = hasPermission(me, 'hotels:read');
  const readFacilities = hasPermission(me, 'facilities:read');
  // Nový hotel opens /hotels/new, which needs hotels:read as well (its section) and hotels:manage:
  // never offered to whoever could not open it (e.g. facilities:read + hotels:manage).
  const canNewHotel = readHotels && hasPermission(me, 'hotels:manage');
  const [types, hotels, facilities] = await Promise.all([
    apiGet('admin/facility-types', z.array(facilityTypeSchema)),
    readHotels ? apiGet('admin/hotels', z.array(hotelSummarySchema)) : null,
    readFacilities ? apiGet('admin/facilities', z.array(facilitySummarySchema)) : null,
  ]);
  const counts = facilities
    ? Object.fromEntries(
        types.map((x) => [x.id, facilities.filter((f) => f.type.id === x.id).length]),
      )
    : null;
  const actions = (canNewHotel || (hasPermission(me, 'facilities:manage') && readFacilities)) && (
    <>
      {canNewHotel && (
        <Link href="/hotels/new" className={buttonClass.secondary}>
          <HotelIcon />
          {t.newHotel}
        </Link>
      )}
      {hasPermission(me, 'facilities:manage') && readFacilities && (
        <Link href="/hotels/facilities/new" className={buttonClass.primary}>
          <PlusIcon />
          {t.facilities.newFacility}
        </Link>
      )}
    </>
  );
  return (
    <>
      <HotelsHeader layout="customers" active="types" title={t.customers.title} actions={actions} />
      <FacilityTypesManager
        types={types}
        counts={counts}
        hotelCount={hotels ? hotels.length : null}
      />
    </>
  );
}
