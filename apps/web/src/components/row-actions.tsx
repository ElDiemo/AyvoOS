'use client';

import { cn } from '@ayvo/ui';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { buttonClass } from '@/components/ui';
import { rowActionsCs as t } from '@/i18n/cs/row-actions';

export type RowAction =
  | { key: string; label: string; href: string }
  | { key: string; label: string; onSelect: () => void };

/**
 * "Přidat akci" at the right of a list row (Hotely, Akvizice): a button that is always visible (no
 * hover needed, also on a phone) opening a short menu of the row's actions — links to existing
 * pages or the existing dialogs. Escape or a click outside closes it and returns the focus; the
 * menu opens upwards when there is no room below, right-aligned so it never widens the page.
 * Without any allowed action the menu says why (`note`) instead of offering anything.
 */
export function RowActions({
  record,
  actions,
  note,
  busy = false,
  testId,
  triggerRef,
  compact = false,
}: {
  /** The record's name, for the accessible label ("Přidat akci pro …"). */
  record: string;
  actions: RowAction[];
  note?: string;
  busy?: boolean;
  testId: string;
  /** The trigger, so a dialog opened from the menu can give the focus back after it closes. */
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  /** "Akce ▾" instead of "+ Přidat akci" (Zákazníci only); the same menu and accessible name. */
  compact?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const own = useRef<HTMLButtonElement>(null);
  const trigger = triggerRef ?? own;
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('a,button')?.focus();
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [open, trigger]);

  const toggle = () => {
    if (open) return setOpen(false);
    const r = trigger.current?.getBoundingClientRect();
    // ~3 items of 40 px + padding; open upwards only when below is short and above is not.
    setAbove(!!r && window.innerHeight - r.bottom < 180 && r.top > 180);
    setOpen(true);
  };

  const item =
    'flex w-full items-center rounded px-3 py-2 text-left text-sm text-stone-800 hover:bg-stone-100 focus:bg-stone-100 focus:outline-none min-h-10';
  return (
    <div ref={box} className="relative inline-block text-left" data-testid={testId}>
      <button
        ref={trigger}
        type="button"
        className={cn(buttonClass.secondary, 'min-h-10 whitespace-nowrap px-3 py-1.5')}
        aria-label={t.addFor(record)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        aria-busy={busy}
        disabled={busy}
        onClick={toggle}
        data-testid={`${testId}-open`}
      >
        {compact ? (
          <>
            {busy ? t.loading : t.compact}
            <svg aria-hidden viewBox="0 0 20 20" fill="currentColor" className="size-4">
              <path
                fillRule="evenodd"
                d="M5.2 7.7a.75.75 0 0 1 1.06.04L10 11.6l3.74-3.86a.75.75 0 1 1 1.08 1.04l-4.28 4.42a.75.75 0 0 1-1.08 0L5.18 8.78a.75.75 0 0 1 .03-1.07Z"
                clipRule="evenodd"
              />
            </svg>
          </>
        ) : (
          <>
            <span aria-hidden="true">+</span>
            {busy ? t.loading : t.add}
          </>
        )}
      </button>
      {open && (
        <div
          ref={menu}
          id={`${id}-menu`}
          role="group"
          aria-label={t.menuFor(record)}
          className={cn(
            'absolute right-0 z-20 flex w-max max-w-[min(15rem,calc(100vw-2rem))] min-w-44 flex-col gap-0.5 rounded-md border border-stone-200 bg-white p-1 shadow-lg',
            above ? 'bottom-full mb-1' : 'top-full mt-1',
          )}
          data-testid={`${testId}-menu`}
        >
          {actions.map((a) =>
            'href' in a ? (
              <Link
                key={a.key}
                href={a.href}
                className={item}
                onClick={() => setOpen(false)}
                data-testid={`${testId}-${a.key}`}
              >
                {a.label}
              </Link>
            ) : (
              <button
                key={a.key}
                type="button"
                className={item}
                onClick={() => {
                  setOpen(false);
                  a.onSelect();
                }}
                data-testid={`${testId}-${a.key}`}
              >
                {a.label}
              </button>
            ),
          )}
          {note && (
            <p className="px-3 py-2 text-xs text-stone-600" data-testid={`${testId}-note`}>
              {note}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
