'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { countryByCode, countryLabel, searchCountries } from '@/lib/country-search';

/**
 * A country by name or ISO code over the existing list (lib/country-options), as an accessible
 * combobox (WAI-ARIA 1.2 "list autocomplete"): type to filter, arrows to move, Enter to choose,
 * Escape to go back. The value is always the stored ISO 3166-1 alpha-2 code; only a choice from
 * the list (or an exact code typed by hand) changes it. A legacy stored value outside the list
 * is shown as it is and kept until the user chooses another country.
 */
export function CountryCombobox({
  id,
  name,
  value,
  onChange,
  invalid = false,
  describedBy,
  className,
  texts,
}: {
  id: string;
  name: string;
  value: string;
  onChange: (code: string) => void;
  invalid?: boolean;
  describedBy?: string;
  className: string;
  texts: { legacy: (code: string) => string; noMatch: string; placeholder: string };
}) {
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const shown = countryLabel(value, texts.legacy);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const options = editing ? searchCountries(text) : searchCountries('');
  const optionId = (i: number) => `${listId}-o${i}`;

  // The shown text follows the stored value whenever the user is not typing.
  const display = editing ? text : shown;

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(`#${CSS.escape(optionId(active))}`)
      ?.scrollIntoView({ block: 'nearest' });
  });

  function choose(code: string) {
    if (code !== value) onChange(code);
    setEditing(false);
    setOpen(false);
  }
  function restore() {
    setEditing(false);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(0);
        return;
      }
      const n = options.length;
      if (n === 0) return;
      setActive((a) => (e.key === 'ArrowDown' ? (a + 1) % n : (a - 1 + n) % n));
    } else if (e.key === 'Enter') {
      if (open && options[active]) {
        e.preventDefault(); // choosing a country never submits the form
        choose(options[active]!.code);
      }
    } else if (e.key === 'Escape') {
      if (open || editing) {
        e.preventDefault();
        restore();
      }
    } else if (e.key === 'Home' && open) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End' && open) {
      e.preventDefault();
      setActive(Math.max(0, options.length - 1));
    }
  }

  function onBlur() {
    if (!editing) return setOpen(false);
    // An exact ISO code typed by hand ("cz") is a choice; anything else goes back to the value.
    const exact = countryByCode(text);
    if (exact) choose(exact.code);
    else if (!text.trim() && value) {
      onChange('');
      restore();
    } else restore();
  }

  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && options[active] ? optionId(active) : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        placeholder={texts.placeholder}
        value={display}
        onChange={(e) => {
          setText(e.target.value);
          setEditing(true);
          setOpen(true);
          setActive(0);
        }}
        onFocus={(e) => e.currentTarget.select()}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        className={className}
        data-testid="country-combobox"
        data-value={value}
      />
      <ul
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={texts.placeholder}
        hidden={!open}
        className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-stone-200 bg-white py-1 text-sm shadow-lg"
      >
        {options.map((o, i) => (
          <li
            key={o.code}
            id={optionId(i)}
            role="option"
            aria-selected={o.code === value}
            // Keep the focus in the input; the click chooses (blur would otherwise come first).
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(o.code)}
            onMouseMove={() => setActive(i)}
            className={`cursor-pointer px-3 py-1.5 ${i === active ? 'bg-emerald-50 text-emerald-950' : 'text-stone-800'} ${o.code === value ? 'font-semibold' : ''}`}
            suppressHydrationWarning
          >
            {o.label}
          </li>
        ))}
        {options.length === 0 && (
          <li role="presentation" className="px-3 py-1.5 text-stone-500">
            {texts.noMatch}
          </li>
        )}
      </ul>
    </div>
  );
}
