'use client';

import { costRateVersionSchema, type CostRateRow } from '@ayvo/types';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { buttonClass } from '@/components/ui';
import { costRatesCs as t } from '@/i18n/cs/finance-cost-rates';
import { apiSend, ClientApiError } from '@/lib/client-api';
import { parseDecimalInput } from '@/lib/decimal-input';

const monthLabel = (m: string) =>
  new Intl.DateTimeFormat('cs', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${m}-15T12:00:00Z`),
  );
const field = 'rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm';

/**
 * A new version of one cost rate (finance:cost_rates_manage). The revision the user saw for that
 * subject and day is sent as expected; one saved meanwhile is refused (CONCURRENT_CHANGE), never
 * overwritten. One request id per attempt (a retry replays); a new one after any edit.
 */
export function CostRateForm({
  row,
  today,
  coverMonth = null,
}: {
  row: CostRateRow;
  today: string;
  /**
   * The month the rate is missing for (a link from Výsledek AYVO): a hint that "Platí od" must be
   * on or before its first day. The date is never changed for the user.
   */
  coverMonth?: string | null;
}) {
  const router = useRouter();
  const id = useId();
  const [amount, setAmount] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      requestId.current = crypto.randomUUID();
      setSaved(false);
    };
  /** The newest revision of this subject for that day, as this page shows it. */
  const expected = row.history
    .filter((v) => v.effectiveFrom === effectiveFrom)
    .reduce<number | null>((m, v) => (m === null || v.revision > m ? v.revision : m), null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const exact = parseDecimalInput(amount, 4);
    if (exact === null) return setError(t.decimalInvalid);
    setBusy(true);
    setError(null);
    try {
      await apiSend('POST', 'admin/finance/cost-rates', costRateVersionSchema, {
        requestId: requestId.current,
        kind: row.kind,
        subjectKey: row.subjectKey,
        // Only an overhead item carries its own name; the others come from the catalogue.
        subjectName: row.kind === 'OVERHEAD_MONTH' ? row.subjectName : null,
        amount: exact,
        effectiveFrom,
        reason: reason.trim(),
        expectedRevision: expected,
      });
      requestId.current = crypto.randomUUID();
      setAmount('');
      setReason('');
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ClientApiError && err.code && t.errors[err.code]
          ? t.errors[err.code]!
          : err instanceof Error
            ? err.message
            : String(err),
      );
      if (err instanceof ClientApiError && err.code === 'CONCURRENT_CHANGE') router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2" data-testid="cost-rate-form" noValidate>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs font-medium" htmlFor={`${id}-amount`}>
          {t.amount}
          <input
            id={`${id}-amount`}
            name="amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => edit(setAmount)(e.target.value)}
            aria-describedby={`${id}-amount-help`}
            className={field}
            required
          />
          <span id={`${id}-amount-help`} className="font-normal text-stone-500">
            {t.amountHelp}
          </span>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium" htmlFor={`${id}-from`}>
          {t.effectiveFrom}
          <input
            id={`${id}-from`}
            name="effectiveFrom"
            type="date"
            value={effectiveFrom}
            onChange={(e) => edit(setEffectiveFrom)(e.target.value)}
            className={field}
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium" htmlFor={`${id}-reason`}>
          {t.reason}
          <input
            id={`${id}-reason`}
            name="reason"
            value={reason}
            maxLength={500}
            onChange={(e) => edit(setReason)(e.target.value)}
            className={field}
            required
          />
        </label>
      </div>
      {coverMonth && (
        <p className="text-xs text-amber-900" data-testid="cost-rate-cover-hint">
          {t.coverHint(
            monthLabel(coverMonth),
            `1. ${Number(coverMonth.slice(5))}. ${coverMonth.slice(0, 4)}`,
          )}
          {effectiveFrom > `${coverMonth}-01` && (
            <span className="font-semibold" data-testid="cost-rate-cover-warning">
              {' '}
              {t.coverWarning}
            </span>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      {saved && <p className="text-xs text-emerald-800">{t.saved}</p>}
      <div>
        <button
          type="submit"
          disabled={busy || !reason.trim() || !amount.trim()}
          className={buttonClass.primary}
        >
          {t.save}
        </button>
      </div>
    </form>
  );
}

/** "Nájem kanceláře" → "OH-NAJEM-KANCELARE": the item's stable key from its name (ASCII). */
export function overheadKey(name: string): string | null {
  const slug = name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug ? `OH-${slug}` : null;
}

/**
 * A new named overhead item (rent, accountant …): its first version. The key comes from the name;
 * the same name later is the same item (a new version). AYVO's overhead is the sum of the items.
 */
export function NewOverheadForm({ today }: { today: string }) {
  const [name, setName] = useState('');
  const key = overheadKey(name);
  return (
    <div className="flex flex-col gap-2" data-testid="overhead-new">
      <label className="flex flex-col gap-1 text-xs font-medium">
        {t.overheadName}
        <input
          name="overheadName"
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
          className={field}
        />
      </label>
      {name.trim() && !key && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {t.overheadNameInvalid}
        </p>
      )}
      {key && (
        <CostRateForm
          today={today}
          row={{
            kind: 'OVERHEAD_MONTH',
            subjectKey: key,
            subjectName: name.trim(),
            unit: 'MONTH',
            status: 'MISSING',
            current: null,
            upcoming: null,
            history: [],
          }}
        />
      )}
    </div>
  );
}
