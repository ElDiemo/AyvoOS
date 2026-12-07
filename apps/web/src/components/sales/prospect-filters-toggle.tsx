'use client';

import { cn } from '@ayvo/ui';
import { useId, useState } from 'react';
import { salesCs } from '@/i18n/cs/sales';

const t = salesCs.list;

/**
 * Akvizice on a phone: the advanced filters behind one "Filtry" button that says how many are
 * active; search stays outside. The fields stay in the form when collapsed (hidden, still sent),
 * so a filter applied from the address keeps working. From `sm` up they are always shown.
 */
export function ProspectFiltersToggle({
  active,
  children,
}: {
  active: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center justify-between rounded border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 sm:hidden"
        data-testid="prospect-filters-toggle"
      >
        <span>
          {t.filtersToggle}
          {active > 0 && (
            <span className="ml-2 rounded bg-stone-900 px-1.5 py-0.5 text-xs text-white">
              {t.filtersActive(active)}
            </span>
          )}
        </span>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      <div
        id={id}
        className={cn(
          open ? 'grid' : 'hidden',
          'grid-cols-1 gap-3 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6',
        )}
        data-testid="prospect-filters-advanced"
      >
        {children}
      </div>
    </div>
  );
}
