import { requirePermission } from '@/lib/session';

/**
 * Hotel pages (doc 028): detail, plan, Nový hotel and portal accounts keep requiring hotels:read,
 * exactly as before ADR 0053. A route group only: the URLs (/hotels/HT-…, /hotels/new,
 * /hotels/users) are unchanged. Each page and the API check again.
 */
export default async function HotelPagesLayout({ children }: { children: React.ReactNode }) {
  await requirePermission('hotels:read');
  return children;
}
