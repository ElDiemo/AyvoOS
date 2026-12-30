import type { OrderView } from '@ayvo/types';
import Link from 'next/link';
import { buttonClass, EmptyState } from '@/components/ui';
import { ordersCs as t } from '@/i18n/cs/orders';

/**
 * An empty list of Expedice → Objednávky. "Dnes" with nothing for today while orders of past days
 * still wait says how many and leads to "Po termínu"; every other view keeps its plain sentence.
 */
export function OrdersEmpty({ view, overdue }: { view: OrderView; overdue: number }) {
  if (view === 'today' && overdue > 0)
    return (
      <div
        className="flex flex-col items-center gap-3 py-10 text-center"
        data-testid="orders-empty-overdue"
      >
        <p className="text-sm text-stone-800">{t.overdueWaiting(overdue)}</p>
        <Link
          href="/dispatch?view=overdue"
          className={buttonClass.primary}
          data-testid="orders-empty-to-overdue"
        >
          {t.overdueOpen} ({overdue})
        </Link>
      </div>
    );
  return <EmptyState>{t.empty[view]}</EmptyState>;
}
