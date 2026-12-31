import { requireAnyPermission } from '@/lib/session';

/**
 * Zákazníci (doc 028, ADR 0053): the section opens with any permission of one of its two sources
 * or the facility types. Hotel pages require hotels:read in their own group, facility pages
 * facilities:*; each page and the API check again.
 */
export default async function GuardedLayout({ children }: { children: React.ReactNode }) {
  await requireAnyPermission(['hotels:read', 'facilities:read', 'facilities:types_manage']);
  return children;
}
