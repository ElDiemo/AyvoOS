'use client';

import { CAPACITY_UNITS, facilityTypeSchema, type FacilityType } from '@ayvo/types';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import {
  ConfirmDialog,
  describedBy,
  fieldClass,
  FormField,
  useAttempt,
} from '@/components/catalog/form-kit';
import { orderErrorText } from '@/components/dispatch/order-errors';
import { buttonClass, Card, EmptyState, ErrorNote } from '@/components/ui';
import { hotelsCs } from '@/i18n/cs/hotels';
import { apiSend } from '@/lib/client-api';

const t = hotelsCs.types;
const units = hotelsCs.facilities.units;

/**
 * Typy zařízení (facilities:types_manage, ADR 0053): create a type (never "Hotel"), deactivate or
 * reactivate it with a reason. Nothing is deleted; an inactive type stays with its facilities.
 * No counts of facilities here (this permission does not read facilities).
 */
export function FacilityTypesManager({ types }: { types: FacilityType[] }) {
  const router = useRouter();
  const id = useId();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<FacilityType | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const create = useAttempt();
  const status = useAttempt();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = name.trim();
    setError(null);
    if (!value) return setNameError(hotelsCs.facilities.form.required);
    if (value.toLocaleLowerCase('cs') === 'hotel') return setNameError(t.hotelNotType);
    setNameError(null);
    const body = { name: value, defaultCapacityUnit: unit || null };
    const result = await create.run(JSON.stringify(body), (requestId) =>
      apiSend('POST', 'admin/facility-types', facilityTypeSchema, { requestId, ...body }),
    );
    if (result.ok) {
      setName('');
      setUnit('');
      router.refresh();
    } else if (result.error) setError(orderErrorText(result.error));
  }

  async function confirm() {
    if (!pending) return;
    if (reason.trim().length < 3) return setReasonError(t.reasonShort);
    const body = { active: !pending.active, reason: reason.trim() };
    const result = await status.run(`${pending.id}:${JSON.stringify(body)}`, (requestId) =>
      apiSend('POST', `admin/facility-types/${pending.id}/status`, facilityTypeSchema, {
        requestId,
        ...body,
      }),
    );
    if (result.ok) {
      setPending(null);
      setReason('');
      router.refresh();
    } else if (result.error) {
      setPending(null);
      setError(orderErrorText(result.error));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <form
          noValidate
          onSubmit={submit}
          className="grid grid-cols-1 items-end gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]"
          data-testid="facility-type-form"
        >
          <FormField id={`${id}-name`} label={t.name} help={t.nameHelp} error={nameError}>
            <input
              id={`${id}-name`}
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={!!nameError}
              aria-describedby={describedBy(`${id}-name`, true, !!nameError)}
              className={fieldClass(!!nameError)}
            />
          </FormField>
          <FormField id={`${id}-unit`} label={t.defaultUnit}>
            <select
              id={`${id}-unit`}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className={fieldClass(false)}
            >
              <option value="">{t.none}</option>
              {CAPACITY_UNITS.map((u) => (
                <option key={u} value={u}>
                  {units[u]}
                </option>
              ))}
            </select>
          </FormField>
          <div>
            <button type="submit" disabled={create.busy} className={buttonClass.primary}>
              {t.create}
            </button>
          </div>
        </form>
        {error && <ErrorNote>{error}</ErrorNote>}
      </Card>
      <Card>
        {types.length === 0 ? (
          <EmptyState>{t.empty}</EmptyState>
        ) : (
          <ul data-testid="facility-types">
            {types.map((x) => (
              <li
                key={x.id}
                data-testid={`facility-type-${x.name}`}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 py-2.5 text-sm first:border-t-0"
              >
                <div className="min-w-0">
                  <p className="font-medium wrap-anywhere">{x.name}</p>
                  <p className="text-xs text-stone-500">
                    {x.active ? t.active : t.inactive}
                    {x.defaultCapacityUnit && ` · ${units[x.defaultCapacityUnit]}`}
                  </p>
                </div>
                <button
                  type="button"
                  className={buttonClass.secondary}
                  onClick={() => {
                    setPending(x);
                    setReason('');
                    setReasonError(null);
                  }}
                >
                  {x.active ? t.deactivate : t.reactivate}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ConfirmDialog
        open={!!pending}
        title={pending ? `${pending.active ? t.deactivate : t.reactivate}: ${pending.name}` : ''}
        confirmLabel={t.confirm}
        danger={!!pending?.active}
        busy={status.busy}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
        testId="facility-type-status"
      >
        <FormField id={`${id}-reason`} label={t.reason} help={t.reasonHelp} error={reasonError}>
          <input
            id={`${id}-reason`}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={!!reasonError}
            aria-describedby={describedBy(`${id}-reason`, true, !!reasonError)}
            className={fieldClass(!!reasonError)}
          />
        </FormField>
      </ConfirmDialog>
    </div>
  );
}
