import { describe, expect, it } from 'vitest';
import { formatters } from './format';

describe('formatters', () => {
  it('keeps the Czech formats the portal had', () => {
    const F = formatters('cs-CZ');
    expect(F.date('2026-12-09')).toBe('9. 12. 2026');
    expect(F.dateTime('2026-12-09T13:05:00Z')).toBe('9. 12. 2026 14:05');
    expect(F.money('1234.5', 'CZK')).toBe('1 234,50 CZK');
  });

  it('follows the language, times in Prague', () => {
    expect(formatters('de-DE').date('2026-12-09')).toBe('9.12.2026');
    expect(formatters('en-GB').date('2026-12-09')).toBe('09/12/2026');
    expect(formatters('en-GB').dateTime('2026-07-01T22:30:00Z')).toBe('02/07/2026, 00:30');
    expect(formatters('de-DE').money('1234.5', 'EUR')).toBe('1.234,50 EUR');
  });

  it('shows a calendar day as that day in any zone', () => {
    expect(formatters('fi-FI').date('2026-01-01')).toBe('1.1.2026');
  });
});
