import { facilityTypeSchema, fulfillmentSiteOptionSchema } from '@ayvo/types';
import { z } from 'zod';
import { FacilityForm } from '@/components/hotels/facility-form';
import { HotelsHeader } from '@/components/hotels/hotels-header';
import { Notice } from '@/components/ui';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { apiGet } from '@/lib/api';
import { requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Přidat zařízení (ADR 0053): only active types, also ones with no facility. Needs
 * facilities:manage AND facilities:read (the active types and the list are read); manage alone
 * opens nothing and no permission is added automatically.
 */
export default async function NewFacilityPage() {
  await requirePermission('facilities:manage');
  await requirePermission('facilities:read');
  const [sites, types] = await Promise.all([
    apiGet('admin/facilities/fulfillment-sites', z.array(fulfillmentSiteOptionSchema)),
    apiGet('admin/facility-types/active', z.array(facilityTypeSchema)),
  ]);
  const f = t.facilities.form;
  return (
    <>
      <HotelsHeader
        layout="customers"
        tabs={false}
        active="list"
        title={f.title}
        back={{ href: '/hotels', label: t.facilities.backToList }}
      />
      {types.length === 0 && <Notice tone="warning">{f.noTypes}</Notice>}
      {sites.length === 0 && <Notice tone="warning">{f.noSites}</Notice>}
      <FacilityForm sites={sites} types={types} />
    </>
  );
}
