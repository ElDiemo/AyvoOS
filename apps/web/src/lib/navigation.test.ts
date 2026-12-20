import { describe, expect, it } from 'vitest';
import { locate, MODULES, visibleModules } from './navigation';

const where = (path: string) => {
  const { module, page } = locate(path);
  return module && page ? `${module.id}/${page.id}` : null;
};

describe('AYVO OS navigation (doc 019)', () => {
  it('has the operational modules Sklad, Výroba, Zákazníci and Expedice, plus the administration', () => {
    const all = MODULES.flatMap((m) => [
      ...m.permissions,
      ...m.pages.flatMap((p) => p.permission ?? []),
    ]);
    expect(
      visibleModules(all)
        .filter((m) => m.section === 'operations')
        .map((m) => m.label),
    ).toEqual(['Sklad', 'Výroba', 'Zákazníci', 'Expedice']);
    expect(
      visibleModules(all)
        .filter((m) => m.section === 'administration')
        .map((m) => m.label),
    ).toEqual(['Správa systému']);
  });

  it('Hotely and Expedice (doc 028) follow their own permissions only', () => {
    const ids = (perms: string[]) => visibleModules(perms).map((m) => m.id);
    // Existing operational permissions never open them.
    expect(ids(['inventory:read', 'production:read', 'crates:read'])).not.toEqual(
      expect.arrayContaining(['hotels']),
    );
    expect(ids(['inventory:read', 'crates:read', 'production:fill'])).not.toContain('dispatch');
    const pages = (perms: string[], id: string) =>
      visibleModules(perms)
        .find((m) => m.id === id)
        ?.pages.map((p) => p.id);
    expect(pages(['hotels:read'], 'hotels')).toEqual(['list']);
    expect(pages(['hotels:read', 'hotels:manage'], 'hotels')).toEqual(['list']);
    // Hotel portal accounts: only for the grant administrators.
    expect(pages(['hotels:read', 'identity:portal_grants_manage'], 'hotels')).toEqual([
      'list',
      'users',
    ]);
    expect(pages(['orders:read', 'orders:pick'], 'dispatch')).toEqual(['orders']);
    expect(pages(['orders:read', 'orders:manage'], 'dispatch')).toEqual(['orders', 'new']);
    expect(ids(['orders:pick'])).not.toContain('dispatch'); // picking needs the order view too
  });

  it('Zákazníci opens the list directly; Obsluhovaná místa and Účty portálu inside', () => {
    const all = ['hotels:read', 'hotels:manage', 'identity:portal_grants_manage'];
    const m = visibleModules(all).find((x) => x.id === 'hotels')!;
    expect(m.label).toBe('Zákazníci');
    expect(m.href).toBe('/hotels');
    expect(m.permissions).toEqual(['hotels:read', 'facilities:read', 'facilities:types_manage']);
    expect(m.pages.map((p) => [p.label, p.href, p.permission ?? p.anyOf])).toEqual([
      ['Obsluhovaná místa', '/hotels', ['hotels:read', 'facilities:read']],
      ['Účty portálu', '/hotels/users', 'identity:portal_grants_manage'],
    ]);
    // The original URLs, details and tabs keep their place under the group.
    expect(where('/hotels')).toBe('hotels/list');
    expect(where('/hotels/HT-000001')).toBe('hotels/list');
    expect(where('/hotels/HT-000001/plan')).toBe('hotels/list');
    // Creating is an action, not a tab: the form belongs to Obsluhovaná místa.
    expect(where('/hotels/new')).toBe('hotels/list');
    expect(where('/hotels/users')).toBe('hotels/users');
    expect(where('/hotels/users/00000000-0000-0000-0000-000000000001')).toBe('hotels/users');
    // No permission, no group (never an empty item).
    expect(visibleModules(['inventory:read']).map((x) => x.id)).not.toContain('hotels');
  });

  it('facilities (ADR 0053): each page under its own permission, never hotels:*', () => {
    const pages = (perms: string[]) =>
      visibleModules(perms)
        .find((m) => m.id === 'hotels')
        ?.pages.map((p) => p.id);
    expect(pages(['facilities:read'])).toEqual(['list']);
    expect(pages(['facilities:read', 'facilities:manage'])).toEqual(['list']);
    // Creating needs reading too; manage alone shows nothing (no implicit permission).
    expect(pages(['facilities:manage'])).toBeUndefined();
    // The entrusted type administrator alone lands on the types.
    expect(pages(['facilities:types_manage'])).toEqual(['types']);
    expect(visibleModules(['facilities:types_manage']).find((m) => m.id === 'hotels')?.href).toBe(
      '/hotels/types',
    );
    expect(
      pages(['hotels:read', 'hotels:manage', 'facilities:read', 'facilities:types_manage']),
    ).toEqual(['list', 'types']);
    expect(where('/hotels/facilities/new')).toBe('hotels/list');
    expect(where('/hotels/facilities/FC-000001')).toBe('hotels/list');
    expect(where('/hotels/types')).toBe('hotels/types');
  });

  it('administration pages follow their own permissions', () => {
    const admin = (perms: string[]) =>
      visibleModules(perms)
        .find((m) => m.id === 'admin')
        ?.pages.map((p) => p.id);
    expect(admin(['identity:users_read', 'sites:manage'])).toEqual(['users', 'roles', 'sites']);
    expect(admin(['identity:users_read'])).toEqual(['users', 'roles']);
    expect(admin(['sites:manage'])).toEqual(['sites']);
    expect(visibleModules(['sites:manage'])[0]!.href).toBe('/admin/sites');
    expect(admin(['inventory:read'])).toBeUndefined();
  });

  it('shows only what the permissions allow', () => {
    expect(visibleModules([]).map((m) => m.id)).toEqual([]);
    expect(visibleModules(['inventory:read']).map((m) => m.id)).toEqual(['warehouse']);
    // Without inventory:receive the receipt form is not offered.
    expect(visibleModules(['inventory:read'])[0]!.pages.map((p) => p.id)).not.toContain(
      'new-receipt',
    );
    expect(
      visibleModules(['inventory:read', 'inventory:receive'])[0]!.pages.map((p) => p.id),
    ).toContain('new-receipt');
    expect(visibleModules(['identity:users_read']).map((m) => m.id)).toEqual(['admin']);
  });

  it('SALES sees only Obchod with its pages (doc 034), the calendar included', () => {
    const modules = visibleModules(['sales:work']);
    expect(modules.map((m) => m.id)).toEqual(['sales']);
    expect(modules[0]!.section).toBe('sales');
    expect(modules[0]!.pages.map((p) => p.href)).toEqual([
      '/sales',
      '/sales/prospects',
      '/sales/tasks',
      '/sales/calendar',
      '/sales/commissions',
    ]);
    expect(locate('/sales/calendar').page?.id).toBe('calendar');
    expect(locate('/sales/commissions').page?.id).toBe('commissions');
    expect(locate('/sales/prospects/AKV-000001').page?.id).toBe('prospects');
    expect(locate('/sales').page?.id).toBe('overview');
  });

  it('a planning role sees only Zásoby of the warehouse (the same tab as the warehouse); the module link opens it', () => {
    const [warehouse, ...rest] = visibleModules(['inventory:stock_summary']);
    expect(rest).toEqual([]);
    expect(warehouse!.id).toBe('warehouse');
    expect(warehouse!.pages.map((p) => p.id)).toEqual(['overview']);
    expect(warehouse!.href).toBe('/warehouse');
    // Full warehouse readers: the same Zásoby tab first, then the rest as before.
    const full = visibleModules(['inventory:read'])[0]!;
    expect(full.href).toBe('/warehouse');
    expect(full.pages.map((p) => p.id)).toEqual(['overview', 'receipts', 'movements', 'suppliers']);
  });

  it('keeps label application out of the warehouse and inside production', () => {
    const warehouse = MODULES.find((m) => m.id === 'warehouse')!;
    const production = MODULES.find((m) => m.id === 'production')!;
    expect(warehouse.pages.map((p) => p.label)).toEqual([
      'Zásoby',
      'Příjem zboží',
      'Příjmy',
      'Pohyby',
      'Dodavatelé',
    ]);
    expect(production.pages.map((p) => p.label)).toEqual([
      'Přehled výroby',
      'Pracovat na pracovišti',
      'Oběh lahví',
      'Bedny',
      'Lahve',
      'Připravit výrobu',
      'Pracoviště a QR',
      'Produkty a receptury',
      'Šablony etiket',
    ]);
    expect(warehouse.pages.some((p) => p.href.includes('label'))).toBe(false);
  });

  /** Production pages as `id:group` (+`(ro)` for a read-only listing) for a permission set. */
  const production = (perms: string[]) =>
    visibleModules(perms)
      .find((m) => m.id === 'production')
      ?.pages.map((p) => `${p.id}:${p.group ?? '-'}${p.readOnly ? '(ro)' : ''}`);

  it('the station is the work entry for EITHER labelling or filling (issue #11 UI-15)', () => {
    expect(production(['production:label_apply'])).toEqual(['station:work']);
    expect(production(['production:fill'])).toEqual(['station:work']);
    expect(production(['production:label_apply', 'production:fill'])).toEqual(['station:work']);
    expect(production([])).toBeUndefined();
    // The module opens on the station for a labelling-only role.
    expect(visibleModules(['production:label_apply'])[0]!.href).toBe('/production/station');
    expect(production(['production:workstations_manage'])).toEqual([
      'setup:setup',
      'workstations:setup',
    ]);
  });

  it('operator works and reads; supervisor and ADMIN also set up (doc 027 §3, roles unchanged)', () => {
    // The system roles' permissions (apps/api/test/identity.e2e.test.ts ROLE_MATRIX).
    const operator = [
      'production:read',
      'production:labels_print',
      'inventory:read',
      'catalog:read',
      'crates:read',
      'production:fill',
      'production:label_apply',
    ];
    const supervisor = [
      ...operator,
      'production:bottles_create',
      'catalog:product_manage',
      'catalog:recipe_approve',
      'crates:register',
      'production:workstations_manage',
      'production:session_takeover',
      'production:cycle_correct',
    ];
    // Operator: no Nastavení group — the catalogue and templates are read-only under Evidence.
    expect(production(operator)).toEqual([
      'overview:-',
      'station:work',
      'crates:records',
      'bottles:records',
      'catalog:records(ro)',
      'templates:records(ro)',
    ]);
    expect(production(supervisor)).toEqual([
      'overview:-',
      'station:work',
      'crates:records',
      'bottles:records',
      'setup:setup',
      'workstations:setup',
      'catalog:setup',
      'templates:records(ro)', // templates are company-wide: ADMIN edits them
    ]);
    expect(production([...supervisor, 'production:templates_manage'])).toContain('templates:setup');
  });

  it('opens Výroba → Bedny to warehouse roles with crates:read only (doc 025 A1)', () => {
    const modules = visibleModules(['inventory:read', 'inventory:receive', 'crates:read']);
    expect(modules.map((m) => m.id)).toEqual(['warehouse', 'production']);
    const production = modules.find((m) => m.id === 'production')!;
    expect(production.pages.map((p) => p.id)).toEqual(['crates']);
    expect(production.href).toBe('/production/crates');
  });

  it('places every existing URL in its module and page', () => {
    expect(where('/')).toBeNull();
    expect(where('/warehouse')).toBe('warehouse/overview');
    expect(where('/warehouse/receipts')).toBe('warehouse/receipts');
    expect(where('/warehouse/receipts/GR-000001')).toBe('warehouse/receipts');
    expect(where('/warehouse/receipts/new')).toBe('warehouse/new-receipt');
    // Former pages (redirects to Zásoby since 2026-11-16) are no tab of their own.
    expect(where('/warehouse/stock')).toBeNull();
    expect(where('/warehouse/availability')).toBeNull();
    expect(where('/production')).toBe('production/overview');
    // Bottles, series and templates keep their URLs but belong to Production.
    expect(where('/bottles')).toBe('production/bottles');
    expect(where('/bottles/history')).toBe('production/bottles');
    expect(where('/bottles/AYV-B-000001')).toBe('production/bottles');
    expect(where('/batches/BC-000001')).toBe('production/bottles');
    expect(where('/label-templates/abc/new-version')).toBe('production/templates');
    // Prefixes match whole path segments only.
    expect(where('/bottlesX')).toBeNull();
    expect(where('/warehouses')).toBeNull();
    expect(where('/admin/users/x')).toBe('admin/users');
    expect(where('/admin/roles/new')).toBe('admin/roles');
    expect(where('/admin/sites/x')).toBe('admin/sites');
    // Oběh lahví (owner 2026-11-09): the hub, Příjem vratek with its receipts, and Po mytí.
    expect(where('/production/cycle')).toBe('production/cycle');
    expect(where('/production/cycle/returns')).toBe('production/cycle');
    expect(where('/production/cycle/returns/VR-000001')).toBe('production/cycle');
    expect(where('/production/cycle/after-wash')).toBe('production/cycle');
    // The former warehouse URLs are redirects (next.config.ts), never warehouse pages.
    expect(where('/warehouse/returns')).toBeNull();
    expect(where('/warehouse/after-wash')).toBeNull();
  });

  it('Oběh lahví is Výroba → Práce with returns:receive only; the warehouse no longer lists it', () => {
    // An account with returns:receive alone: Výroba with just Oběh lahví, opened on it; no Sklad.
    const modules = visibleModules(['returns:receive']);
    expect(modules.map((m) => m.id)).toEqual(['production']);
    expect(production(['returns:receive'])).toEqual(['cycle:work']);
    expect(modules[0]!.href).toBe('/production/cycle');
    // Next to the station for those who may work there; never for the station alone.
    expect(production(['returns:receive', 'production:fill'])).toEqual([
      'station:work',
      'cycle:work',
    ]);
    expect(production(['production:fill', 'production:label_apply'])).toEqual(['station:work']);
    for (const perms of [['inventory:read'], ['inventory:read', 'returns:receive']]) {
      expect(
        visibleModules(perms)
          .find((m) => m.id === 'warehouse')!
          .pages.map((p) => p.id),
      ).not.toEqual(expect.arrayContaining(['returns']));
    }
  });

  it('Finance (doc 042): five work pages, views by permission, the settings apart; every former URL kept', () => {
    const finance = (...perms: string[]) => visibleModules(perms).find((m) => m.id === 'finance');
    const all = finance(
      'finance:documents_read',
      'finance:billing_read',
      'finance:invoices_read',
      'finance:bank_read',
      'finance:issuer_manage',
    )!;
    expect(all.pages.map((p) => [p.id, p.href, p.label, !!p.aside])).toEqual([
      ['overview', '/finance', 'Přehled', false],
      ['invoices', '/finance/invoices', 'Faktury hotelům', false],
      ['documents', '/finance/documents', 'Přijaté doklady', false],
      ['bank', '/finance/bank', 'Banka a platby', false],
      ['exports', '/finance/exports', 'Pro účetní', false],
      ['settings', '/finance/settings/company', 'Nastavení Financí', true],
    ]);
    expect(all.pages.find((p) => p.id === 'invoices')!.views!.map((v) => v.label)).toEqual([
      'Faktury',
      'Fakturační podmínky',
      'Plátci',
    ]);
    expect(all.pages.find((p) => p.id === 'bank')!.views!.map((v) => v.label)).toEqual([
      'Pohyby z banky',
      'Platby a přiřazení',
    ]);
    // One strip, no sections (no page is grouped); the module opens on the overview.
    expect(all.pages.some((p) => p.group)).toBe(false);
    expect(all.href).toBe('/finance');
    // A page with views links to the first view the user may open, and lists only those.
    const billingOnly = finance('finance:billing_read')!;
    expect(billingOnly.pages.map((p) => [p.id, p.href])).toEqual([
      ['overview', '/finance'],
      ['invoices', '/finance/billing'],
      ['settings', '/finance/settings/prices'],
    ]);
    expect(billingOnly.pages[1]!.views!.map((v) => v.id)).toEqual(['billing', 'customers']);
    expect(billingOnly.pages[2]!.views!.map((v) => v.id)).toEqual(['prices']);
    const invoicesOnly = finance('finance:invoices_read')!;
    expect(invoicesOnly.pages.map((p) => [p.id, p.href])).toEqual([
      ['overview', '/finance'],
      ['invoices', '/finance/invoices'],
      ['bank', '/finance/payments'],
    ]);
    expect(finance('finance:bank_read')!.pages.map((p) => [p.id, p.href])).toEqual([
      ['overview', '/finance'],
      ['bank', '/finance/bank'],
    ]);
    expect(finance('finance:issuer_manage')!.pages.map((p) => p.id)).toEqual([
      'overview',
      'settings',
    ]);
    expect(finance('sales:work')).toBeUndefined();
    // Every former URL belongs to its main page (details included).
    for (const [url, id] of [
      ['/finance', 'overview'],
      ['/finance/invoices', 'invoices'],
      ['/finance/invoices/new', 'invoices'],
      ['/finance/invoices/T2026-00001', 'invoices'],
      ['/finance/billing', 'invoices'],
      ['/finance/billing/agreements/BA-000001', 'invoices'],
      ['/finance/billing/customers/BC-000001', 'invoices'],
      ['/finance/documents', 'documents'],
      ['/finance/documents/new', 'documents'],
      ['/finance/documents/take-over', 'documents'],
      ['/finance/documents/FD-000001', 'documents'],
      ['/finance/bank', 'bank'],
      ['/finance/payments', 'bank'],
      ['/finance/exports', 'exports'],
      ['/finance/exports/AE-000001', 'exports'],
      ['/finance/settings/company', 'settings'],
    ] as const) {
      expect([url, locate(url).page?.id]).toEqual([url, id]);
    }
  });
});
