'use client';

import {
  transportRateSchema,
  type TransportRate,
  type TransportRateVersionInput,
} from '@ayvo/types';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { buttonClass } from '@/components/ui';
import { transportRatesCs as t } from '@/i18n/cs/finance-transport-rates';
import { apiSend, ClientApiError } from '@/lib/client-api';
import { COUNTRY_OPTIONS } from '@/lib/country-options';
import { parseDecimalInput } from '@/lib/decimal-input';

const field = 'rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm';
const label = 'flex min-w-0 flex-col gap-1 text-xs font-medium';
type Model = TransportRate['model'];

interface Band {
  fromKg: string;
  toKg: string;
  price: string;
}
interface Surcharge {
  label: string;
  kind: 'PERCENT' | 'PER_UNIT' | 'PER_SHIPMENT';
  value: string;
}
interface VersionState {
  effectiveFrom: string;
  source: 'QUOTE' | 'CONTRACT' | 'TEST';
  cratePrice: string;
  cratesPerPallet: string;
  palletTareKg: string;
  palletLengthMm: string;
  palletWidthMm: string;
  palletHeightMm: string;
  stackable: '' | 'yes' | 'no';
  volumetricKgPerM3: string;
  ruleScope: '' | 'PER_PALLET' | 'PER_SHIPMENT';
  minChargeableKg: string;
  chargeableStepKg: string;
  bands: Band[];
  surcharges: Surcharge[];
  reason: string;
}
const emptyVersion = (today: string): VersionState => ({
  effectiveFrom: today,
  source: 'QUOTE',
  cratePrice: '',
  cratesPerPallet: '',
  palletTareKg: '',
  palletLengthMm: '',
  palletWidthMm: '',
  palletHeightMm: '',
  stackable: '',
  volumetricKgPerM3: '',
  ruleScope: '',
  minChargeableKg: '',
  chargeableStepKg: '',
  bands: [{ fromKg: '0', toKg: '', price: '' }],
  surcharges: [],
  reason: '',
});

/**
 * The version fields as the API takes them — exact decimals (comma or dot), never a float; an
 * empty optional field is null; a wrong number refuses the form (the message names the field).
 */
/** A volumetric rule needs the whole pallet: the dimension fields still empty (marked in the form). */
function missingDims(v: VersionState): ('palletLengthMm' | 'palletWidthMm' | 'palletHeightMm')[] {
  const volumetric =
    v.volumetricKgPerM3.trim() !== '' && !/^0+([.,]0*)?$/.test(v.volumetricKgPerM3.trim());
  if (!volumetric) return [];
  return (['palletLengthMm', 'palletWidthMm', 'palletHeightMm'] as const).filter(
    (k) => !v[k].trim(),
  );
}

function toInput(model: Model, v: VersionState): TransportRateVersionInput | string {
  const dec = (s: string, places: number, name: string) => {
    if (!s.trim()) return null;
    const d = parseDecimalInput(s, places);
    if (d === null) throw new Error(t.form.invalid(name));
    return d.replace(/\.?0+$/, '') || '0';
  };
  const int = (s: string, name: string) => {
    if (!s.trim()) return null;
    if (!/^\d+$/.test(s.trim())) throw new Error(t.form.invalid(name));
    return Number(s.trim());
  };
  if (model === 'PALLET_BAND' && missingDims(v).length > 0) return t.form.dimsRequired;
  try {
    const pallet = model === 'PALLET_BAND';
    return {
      effectiveFrom: v.effectiveFrom,
      source: v.source,
      cratePrice: pallet ? null : dec(v.cratePrice, 4, t.form.cratePrice),
      cratesPerPallet: pallet ? int(v.cratesPerPallet, t.form.cratesPerPallet) : null,
      palletTareKg: pallet ? dec(v.palletTareKg, 3, t.form.palletTareKg) : null,
      palletLengthMm: pallet ? int(v.palletLengthMm, t.form.dims) : null,
      palletWidthMm: pallet ? int(v.palletWidthMm, t.form.dims) : null,
      palletHeightMm: pallet ? int(v.palletHeightMm, t.form.dims) : null,
      stackable: pallet && v.stackable ? v.stackable === 'yes' : null,
      volumetricKgPerM3: pallet ? dec(v.volumetricKgPerM3, 3, t.form.volumetric) : null,
      chargeableRuleScope: pallet && v.ruleScope ? v.ruleScope : null,
      minChargeableKg: pallet ? dec(v.minChargeableKg, 3, t.form.min) : null,
      chargeableStepKg: pallet ? dec(v.chargeableStepKg, 3, t.form.step) : null,
      bands: pallet
        ? v.bands
            .filter((b) => b.fromKg.trim() || b.toKg.trim() || b.price.trim())
            .map((b) => ({
              fromKg: dec(b.fromKg, 3, t.form.bandFrom) ?? '0',
              toKg: dec(b.toKg, 3, t.form.bandTo) ?? '',
              price: dec(b.price, 4, t.form.bandPrice) ?? '',
            }))
        : [],
      surcharges: v.surcharges
        .filter((s) => s.label.trim() || s.value.trim())
        .map((s) => ({
          label: s.label.trim(),
          kind: s.kind,
          value: dec(s.value, 4, t.form.surchargeValue) ?? '',
        })),
      reason: v.reason.trim(),
    };
  } catch (e) {
    return (e as Error).message;
  }
}

function useSend() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const fresh = () => {
    requestId.current = crypto.randomUUID();
    setSaved(false);
  };
  async function send(path: string, body: Record<string, unknown>, done: () => void) {
    setBusy(true);
    setError(null);
    try {
      await apiSend('POST', path, transportRateSchema, { requestId: requestId.current, ...body });
      fresh();
      done();
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ClientApiError && err.code && t.errors[err.code]
          ? t.errors[err.code]!
          : err instanceof ClientApiError && err.status === 400
            ? t.errors.VALIDATION_FAILED!
            : err instanceof Error
              ? err.message
              : String(err),
      );
      if (err instanceof ClientApiError && err.code === 'CONCURRENT_CHANGE') router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, saved, send, fresh, setError };
}

/** The version fields of one model (shared by a new line and a new version). */
function VersionFields({
  model,
  v,
  set,
}: {
  model: Model;
  v: VersionState;
  set: (next: VersionState) => void;
}) {
  const id = useId();
  const missing = model === 'PALLET_BAND' ? missingDims(v) : [];
  const input = (key: keyof VersionState, text: string, type = 'text') => {
    const invalid = (missing as string[]).includes(key);
    return (
      <label className={label} htmlFor={`${id}-${key}`}>
        {text}
        <input
          id={`${id}-${key}`}
          type={type}
          inputMode={type === 'text' ? 'decimal' : undefined}
          value={v[key] as string}
          onChange={(e) => set({ ...v, [key]: e.target.value })}
          aria-invalid={invalid || undefined}
          className={`${field} ${invalid ? 'border-red-500' : ''}`}
        />
        {invalid && <span className="font-normal text-red-700">{t.form.dimRequired}</span>}
      </label>
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {input('effectiveFrom', t.form.effectiveFrom, 'date')}
        <label className={label} htmlFor={`${id}-source`}>
          {t.form.source}
          <select
            id={`${id}-source`}
            value={v.source}
            onChange={(e) => set({ ...v, source: e.target.value as VersionState['source'] })}
            className={field}
          >
            {(['QUOTE', 'CONTRACT', 'TEST'] as const).map((s) => (
              <option key={s} value={s}>
                {t.source[s]}
              </option>
            ))}
          </select>
        </label>
        {model === 'PER_CRATE' && input('cratePrice', t.form.cratePrice)}
      </div>
      {model === 'PALLET_BAND' && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {input('cratesPerPallet', t.form.cratesPerPallet)}
            {input('palletTareKg', t.form.palletTareKg)}
            {input('palletLengthMm', t.form.length)}
            {input('palletWidthMm', t.form.width)}
            {input('palletHeightMm', t.form.height)}
            <label className={label} htmlFor={`${id}-stackable`}>
              {t.form.stackable}
              <select
                id={`${id}-stackable`}
                value={v.stackable}
                onChange={(e) =>
                  set({ ...v, stackable: e.target.value as VersionState['stackable'] })
                }
                className={field}
              >
                <option value="">—</option>
                <option value="yes">{t.stackable(true)}</option>
                <option value="no">{t.stackable(false)}</option>
              </select>
            </label>
            {input('volumetricKgPerM3', t.form.volumetric)}
            <label className={label} htmlFor={`${id}-ruleScope`}>
              {t.form.ruleScope}
              <select
                id={`${id}-ruleScope`}
                value={v.ruleScope}
                onChange={(e) =>
                  set({ ...v, ruleScope: e.target.value as VersionState['ruleScope'] })
                }
                className={field}
              >
                <option value="">{t.form.ruleScopeNone}</option>
                <option value="PER_PALLET">{t.ruleScope.PER_PALLET}</option>
                <option value="PER_SHIPMENT">{t.ruleScope.PER_SHIPMENT}</option>
              </select>
            </label>
            {input('minChargeableKg', t.form.min)}
            {input('chargeableStepKg', t.form.step)}
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-semibold">{t.form.bands}</legend>
            {v.bands.map((b, i) => (
              <div key={i} className="grid grid-cols-3 gap-2" data-testid="transport-band-row">
                {(['fromKg', 'toKg', 'price'] as const).map((k) => (
                  <label key={k} className={label}>
                    {k === 'fromKg'
                      ? t.form.bandFrom
                      : k === 'toKg'
                        ? t.form.bandTo
                        : t.form.bandPrice}
                    <input
                      inputMode="decimal"
                      value={b[k]}
                      onChange={(e) =>
                        set({
                          ...v,
                          bands: v.bands.map((x, j) =>
                            j === i ? { ...x, [k]: e.target.value } : x,
                          ),
                        })
                      }
                      className={field}
                    />
                  </label>
                ))}
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                set({ ...v, bands: [...v.bands, { fromKg: '', toKg: '', price: '' }] })
              }
              className="self-start text-xs font-medium text-emerald-900 hover:underline"
            >
              {t.form.addBand}
            </button>
          </fieldset>
        </>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="text-xs font-semibold">{t.surcharges}</legend>
        {v.surcharges.map((s, i) => (
          <div key={i} className="grid grid-cols-3 gap-2" data-testid="transport-surcharge-row">
            <label className={label}>
              {t.form.surchargeLabel}
              <input
                value={s.label}
                onChange={(e) =>
                  set({
                    ...v,
                    surcharges: v.surcharges.map((x, j) =>
                      j === i ? { ...x, label: e.target.value } : x,
                    ),
                  })
                }
                className={field}
              />
            </label>
            <label className={label}>
              {t.form.surchargeKind}
              <select
                value={s.kind}
                onChange={(e) =>
                  set({
                    ...v,
                    surcharges: v.surcharges.map((x, j) =>
                      j === i ? { ...x, kind: e.target.value as Surcharge['kind'] } : x,
                    ),
                  })
                }
                className={field}
              >
                {(['PERCENT', 'PER_UNIT', 'PER_SHIPMENT'] as const).map((k) => (
                  <option key={k} value={k}>
                    {t.surchargeKind[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              {t.form.surchargeValue}
              <input
                inputMode="decimal"
                value={s.value}
                onChange={(e) =>
                  set({
                    ...v,
                    surcharges: v.surcharges.map((x, j) =>
                      j === i ? { ...x, value: e.target.value } : x,
                    ),
                  })
                }
                className={field}
              />
            </label>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            set({ ...v, surcharges: [...v.surcharges, { label: '', kind: 'PERCENT', value: '' }] })
          }
          className="self-start text-xs font-medium text-emerald-900 hover:underline"
        >
          {t.form.addSurcharge}
        </button>
      </fieldset>
      {input('reason', t.form.reason)}
    </div>
  );
}

function Feedback({ error, saved }: { error: string | null; saved: boolean }) {
  return (
    <>
      {error && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      {saved && <p className="text-xs text-emerald-800">{t.form.saved}</p>}
    </>
  );
}

/** A new rate line with its first version (finance:cost_rates_manage). */
export function NewTransportRateForm({ today }: { today: string }) {
  const id = useId();
  const [line, setLine] = useState({
    carrier: 'PPL' as TransportRate['carrier'],
    service: '',
    siteCode: '',
    countryCode: 'CZ',
    postalFrom: '',
    postalTo: '',
    direction: 'OUTBOUND' as TransportRate['direction'],
    model: 'PER_CRATE' as Model,
    palletUnit: 'PER_PALLET' as NonNullable<TransportRate['palletUnit']>,
  });
  const [v, setV] = useState(emptyVersion(today));
  const { busy, error, saved, send, fresh, setError } = useSend();
  const edit =
    <T,>(f: (x: T) => void) =>
    (x: T) => {
      f(x);
      fresh();
    };
  const sel = (key: keyof typeof line, text: string, options: [string, string][]) => (
    <label className={label} htmlFor={`${id}-${key}`}>
      {text}
      <select
        id={`${id}-${key}`}
        value={line[key]}
        onChange={(e) => edit(setLine)({ ...line, [key]: e.target.value })}
        className={field}
      >
        {options.map(([value, text]) => (
          <option key={value} value={value} suppressHydrationWarning>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  const txt = (key: 'service' | 'siteCode' | 'postalFrom' | 'postalTo', text: string) => (
    <label className={label} htmlFor={`${id}-${key}`}>
      {text}
      <input
        id={`${id}-${key}`}
        value={line[key]}
        onChange={(e) =>
          edit(setLine)({
            ...line,
            [key]: key === 'siteCode' ? e.target.value.toUpperCase() : e.target.value,
          })
        }
        className={field}
      />
    </label>
  );
  return (
    <form
      className="flex flex-col gap-3"
      data-testid="transport-rate-new"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const version = toInput(line.model, v);
        if (typeof version === 'string') return setError(version);
        void send(
          'admin/finance/transport-rates',
          {
            carrier: line.carrier,
            service: line.service.trim(),
            siteCode: line.siteCode.trim(),
            countryCode: line.countryCode,
            postalFrom: line.postalFrom.trim() || null,
            postalTo: line.postalTo.trim() || null,
            direction: line.direction,
            model: line.model,
            palletUnit: line.model === 'PALLET_BAND' ? line.palletUnit : null,
            version,
          },
          () => setV(emptyVersion(today)),
        );
      }}
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {sel('carrier', t.form.carrier, [
          ['PPL', 'PPL'],
          ['GEIS', t.form.geis],
          ['OTHER', t.form.other],
        ])}
        {txt('service', t.form.service)}
        {txt('siteCode', t.form.siteCode)}
        {sel(
          'countryCode',
          t.form.country,
          COUNTRY_OPTIONS.map((c) => [c.code, c.label]),
        )}
        {txt('postalFrom', t.form.postalFrom)}
        {txt('postalTo', t.form.postalTo)}
        {sel('direction', t.form.direction, [
          ['OUTBOUND', t.direction.OUTBOUND!],
          ['RETURN', t.direction.RETURN!],
        ])}
        {sel('model', t.form.model, [
          ['PER_CRATE', t.model.PER_CRATE!],
          ['PALLET_BAND', t.model.PALLET_BAND!],
        ])}
        {line.model === 'PALLET_BAND' &&
          sel('palletUnit', t.form.palletUnit, [
            ['PER_PALLET', t.palletUnit.PER_PALLET!],
            ['PER_SHIPMENT', t.palletUnit.PER_SHIPMENT!],
          ])}
      </div>
      <VersionFields model={line.model} v={v} set={edit(setV)} />
      <Feedback error={error} saved={saved} />
      <div>
        <button type="submit" disabled={busy} className={buttonClass.primary}>
          {t.form.create}
        </button>
      </div>
    </form>
  );
}

/** A new version of an existing line (the newest revision shown is the one expected). */
export function NewTransportVersionForm({ rate, today }: { rate: TransportRate; today: string }) {
  const [v, setV] = useState(emptyVersion(today));
  const { busy, error, saved, send, fresh, setError } = useSend();
  return (
    <form
      className="flex flex-col gap-3"
      data-testid="transport-version-new"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const version = toInput(rate.model, v);
        if (typeof version === 'string') return setError(version);
        void send(
          `admin/finance/transport-rates/${rate.code}/versions`,
          { expectedRevision: rate.history[0]?.revision ?? 0, version },
          () => setV(emptyVersion(today)),
        );
      }}
    >
      <VersionFields
        model={rate.model}
        v={v}
        set={(x) => {
          setV(x);
          fresh();
        }}
      />
      <Feedback error={error} saved={saved} />
      <div>
        <button type="submit" disabled={busy} className={buttonClass.primary}>
          {t.form.saveVersion}
        </button>
      </div>
    </form>
  );
}
