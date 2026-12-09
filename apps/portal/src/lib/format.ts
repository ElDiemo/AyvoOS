/**
 * Dates, times and amounts in the visitor's language (BCP 47 locale). Times always in
 * Europe/Prague, the zone of AYVO's operations; a calendar day (YYYY-MM-DD) is shown as that day.
 */
export function formatters(locale: string) {
  const money = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const day = new Intl.DateTimeFormat(locale, { timeZone: 'UTC' });
  const moment = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Prague',
  });
  const size = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const separator =
    new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ??
    '.';
  return {
    money: (amount: string, currency: string) => `${money.format(Number(amount))} ${currency}`,
    date: (iso: string) => day.format(new Date(`${iso}T12:00:00Z`)),
    dateTime: (iso: string) => moment.format(new Date(iso)),
    megabytes: (bytes: number) => size.format(bytes / (1024 * 1024)),
    /** An exact decimal string ("12.500") in the language's notation — never through a float. */
    decimal: (exact: string) => exact.replace('.', separator),
  };
}

export type Formatters = ReturnType<typeof formatters>;
