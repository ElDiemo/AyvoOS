'use client';

import {
  CAPACITY_UNITS,
  facilityDetailSchema,
  ISO_COUNTRY_CODES,
  type FacilityType,
  type FulfillmentSiteOption,
} from '@ayvo/types';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useRef, useState } from 'react';
import {
  describedBy,
  ErrorSummary,
  fieldClass,
  FormField,
  useAttempt,
  useFocusFirstError,
} from '@/components/catalog/form-kit';
import { orderErrorText } from '@/components/dispatch/order-errors';
import Link from 'next/link';
import { buttonClass } from '@/components/ui';
import { hotelsCs } from '@/i18n/cs/hotels';
import { apiSend } from '@/lib/client-api';

const t = hotelsCs.facilities.form;
const units = hotelsCs.facilities.units;
const FIELDS = [
  'facilityTypeId',
  'name',
  'addressLine1',
  'addressLine2',
  'postalCode',
  'city',
  'countryCode',
  'fulfillmentSiteId',
  'capacity',
  'capacityUnit',
] as const;
type FieldName = (typeof FIELDS)[number];
const OPTIONAL: readonly FieldName[] = ['addressLine2', 'capacity', 'capacityUnit'];

/**
 * The verified ISO 3166-1 list the API accepts (never the browser's extra region codes such as
 * EU, UN or ZZ, and no market list of our own), named in Czech.
 */
function countries(): { code: string; name: string }[] {
  const names = new Intl.DisplayNames(['cs'], { type: 'region', fallback: 'code' });
  const collator = new Intl.Collator('cs');
  return ISO_COUNTRY_CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort((x, y) =>
    collator.compare(x.name, y.name),
  );
}

/**
 * Přidat zařízení (facilities:manage, ADR 0053): an active type (also one with no facility yet),
 * the delivery address, an explicitly chosen serving site and an optional capacity with its unit
 * (the type's default unit preselected). Creates no payer, role or portal access.
 */
export function FacilityForm({
  sites,
  types,
}: {
  sites: FulfillmentSiteOption[];
  types: FacilityType[];
}) {
  const router = useRouter();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const focusError = useFocusFirstError(form);
  const countryList = useMemo(countries, []);
  const [v, setV] = useState<Record<FieldName, string>>(
    () =>
      Object.fromEntries(
        FIELDS.map((f) => [
          f,
          f === 'facilityTypeId' && types.length === 1
            ? types[0]!.id
            : f === 'capacityUnit' && types.length === 1
              ? (types[0]!.defaultCapacityUnit ?? '')
              : '',
        ]),
      ) as Record<FieldName, string>,
  );
  const [errors, setErrors] = useState<Partial<Record<FieldName, string | null>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // The unit came from the type (follows a change of type) until the user chooses one.
  const [unitChosen, setUnitChosen] = useState(false);
  const { busy, run } = useAttempt();

  function chooseType(typeId: string) {
    const unit = types.find((x) => x.id === typeId)?.defaultCapacityUnit ?? '';
    // A unit chosen by hand stays; a preselected one follows the new type, also to none.
    setV((cur) => ({
      ...cur,
      facilityTypeId: typeId,
      capacityUnit: unitChosen ? cur.capacityUnit : unit,
    }));
  }
  function chooseUnit(unit: string) {
    setUnitChosen(unit !== '');
    setV((cur) => ({ ...cur, capacityUnit: unit }));
  }
  // The serving site never decides the place's country (doc 022 §7): chosen on its own.
  function chooseSite(siteId: string) {
    setV((cur) => ({ ...cur, fulfillmentSiteId: siteId }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: Partial<Record<FieldName, string | null>> = {};
    for (const f of FIELDS) if (!OPTIONAL.includes(f) && !v[f].trim()) next[f] = t.required;
    const capacity = v.capacity.trim();
    if (capacity && !/^[1-9]\d{0,6}$/.test(capacity)) next.capacity = t.capacityInvalid;
    else if (capacity && !v.capacityUnit) next.capacityUnit = t.unitRequired;
    // A unit preselected by the type without a number is simply not sent.
    setErrors(next);
    setFormError(null);
    if (Object.values(next).some(Boolean)) return focusError();
    const body = {
      facilityTypeId: v.facilityTypeId,
      name: v.name.trim(),
      addressLine1: v.addressLine1.trim(),
      addressLine2: v.addressLine2.trim() || null,
      postalCode: v.postalCode.trim(),
      city: v.city.trim(),
      countryCode: v.countryCode,
      fulfillmentSiteId: v.fulfillmentSiteId,
      capacity: capacity ? Number(capacity) : null,
      capacityUnit: capacity ? v.capacityUnit : null,
    };
    const result = await run(JSON.stringify(body), (requestId) =>
      apiSend('POST', 'admin/facilities', facilityDetailSchema, { requestId, ...body }),
    );
    if (result.ok) router.push(`/hotels/facilities/${result.value.code}`);
    else if (result.error) setFormError(orderErrorText(result.error));
  }

  const field = (name: FieldName, label: string, control: React.ReactNode, help?: string) => (
    <FormField id={`${id}-${name}`} label={label} help={help} error={errors[name]}>
      {control}
    </FormField>
  );
  const common = (name: FieldName, help = false) => ({
    id: `${id}-${name}`,
    name,
    'aria-invalid': !!errors[name],
    'aria-describedby': describedBy(`${id}-${name}`, help, !!errors[name]),
    className: fieldClass(!!errors[name]),
  });
  const input = (name: FieldName, label: string, placeholder?: string) =>
    field(
      name,
      label,
      <input
        {...common(name)}
        type="text"
        placeholder={placeholder}
        value={v[name]}
        maxLength={200}
        onChange={(e) => setV({ ...v, [name]: e.target.value })}
      />,
    );

  const section = 'rounded-xl border border-stone-200 bg-white p-5 sm:p-6';
  return (
    <form
      ref={form}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
      data-testid="facility-form"
    >
      <section className={section} aria-labelledby={`${id}-place`}>
        <h2 id={`${id}-place`} className="mb-5 text-lg font-semibold">
          {t.placeHeading}
        </h2>
        <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
          {input('name', t.name, t.namePlaceholder)}
          {field(
            'facilityTypeId',
            t.type,
            <select
              {...common('facilityTypeId', true)}
              value={v.facilityTypeId}
              onChange={(e) => chooseType(e.target.value)}
            >
              <option value="">{t.choose}</option>
              {types.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>,
            t.typeHelp,
          )}
          {field(
            'countryCode',
            t.country,
            <select
              {...common('countryCode', true)}
              value={v.countryCode}
              onChange={(e) => setV({ ...v, countryCode: e.target.value })}
            >
              <option value="">{t.choose}</option>
              {countryList.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>,
            t.countryHelp,
          )}
          {input('city', t.city)}
          {field(
            'fulfillmentSiteId',
            t.site,
            <select
              {...common('fulfillmentSiteId', true)}
              value={v.fulfillmentSiteId}
              onChange={(e) => chooseSite(e.target.value)}
            >
              <option value="">{t.choose}</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>,
            t.siteHelp,
          )}
          {input('addressLine1', t.addressLine1)}
          {input('addressLine2', t.addressLine2)}
          {input('postalCode', t.postalCode)}
        </div>
      </section>
      <section className={section} aria-labelledby={`${id}-scope`}>
        <h2 id={`${id}-scope`} className="mb-5 text-lg font-semibold">
          {t.scopeHeading}
        </h2>
        <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
          {field(
            'capacity',
            t.capacity,
            <input
              {...common('capacity', true)}
              type="text"
              inputMode="numeric"
              placeholder={t.capacityPlaceholder}
              value={v.capacity}
              maxLength={7}
              onChange={(e) => setV({ ...v, capacity: e.target.value })}
            />,
            t.capacityHelp,
          )}
          {field(
            'capacityUnit',
            t.capacityUnit,
            <select
              {...common('capacityUnit')}
              value={v.capacityUnit}
              onChange={(e) => chooseUnit(e.target.value)}
            >
              <option value="">{t.choose}</option>
              {CAPACITY_UNITS.map((u) => (
                <option key={u} value={u}>
                  {units[u]}
                </option>
              ))}
            </select>,
          )}
        </div>
      </section>
      <ErrorSummary errors={errors} formError={formError} />
      <div className="flex flex-wrap justify-end gap-2">
        <Link href="/hotels" className={buttonClass.secondary}>
          {t.cancel}
        </Link>
        <button
          type="submit"
          disabled={busy || sites.length === 0 || types.length === 0}
          className={buttonClass.primary}
        >
          {t.submit}
        </button>
      </div>
    </form>
  );
}
