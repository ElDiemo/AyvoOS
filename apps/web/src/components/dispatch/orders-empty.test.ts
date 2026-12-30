import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OrdersEmpty } from './orders-empty';

const html = (view: 'today' | 'future' | 'overdue' | 'closed', overdue: number) =>
  renderToStaticMarkup(OrdersEmpty({ view, overdue }));

describe('Expedice: an empty "Dnes" with orders past their day', () => {
  it('says the exact number and links to Po termínu', () => {
    const one = html('today', 1);
    expect(one).toContain('1 objednávka je po termínu');
    expect(one).toContain('href="/dispatch?view=overdue"');
    expect(one).toContain('Zobrazit po termínu (1)');
    expect(html('today', 3)).toContain('3 objednávky jsou po termínu');
    expect(html('today', 7)).toContain('7 objednávek je po termínu');
  });
  it('keeps the plain sentence without overdue orders and in the other views', () => {
    expect(html('today', 0)).toContain('Na dnešek nečeká žádná objednávka.');
    expect(html('today', 0)).not.toContain('view=overdue');
    expect(html('future', 4)).toContain('Žádné budoucí objednávky.');
    expect(html('overdue', 0)).toContain('Žádná objednávka po termínu.');
    expect(html('closed', 2)).not.toContain('view=overdue');
  });
});
