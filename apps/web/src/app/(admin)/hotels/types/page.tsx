import { facilityTypeSchema } from '@ayvo/types';
import { z } from 'zod';
import { FacilityTypesManager } from '@/components/hotels/facility-types-manager';
import { HotelsHeader } from '@/components/hotels/hotels-header';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { apiGet } from '@/lib/api';
import { requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Typy zařízení (facilities:types_manage only, ADR 0053). */
export default async function FacilityTypesPage() {
  await requirePermission('facilities:types_manage');
  const types = await apiGet('admin/facility-types', z.array(facilityTypeSchema));
  return (
    <>
      <HotelsHeader active="types" title={t.types.title} subtitle={t.types.subtitle} />
      <FacilityTypesManager types={types} />
    </>
  );
}
