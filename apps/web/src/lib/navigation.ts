import type { PermissionCode } from '@ayvo/types';
import { carriersCs } from '../i18n/cs/carriers';
import { identityCs } from '../i18n/cs/identity';
import { shellCs } from '../i18n/cs/shell';

/**
 * AYVO OS information architecture (doc 019): the application is organized by company
 * functions, not by database entities. Each operational module owns its pages; the global
 * navigation lists only the overview and the modules.
 *
 * `prefixes`: URL paths that belong to a page in addition to its own `href` — e.g. the bottle
 * pages keep their established URLs (/bottles, /batches) but belong to Production.
 * `exact`: the page matches only its own URL (module overviews), not everything below it.
 */
/**
 * Groups inside a module (doc 027): Práce (the work entry, shown as a prominent button), Evidence
 * (records) and Nastavení (setup). Placement is orientation only, never authorization: the API
 * and each page check the permissions on their own.
 */
export type NavGroup = 'work' | 'records' | 'setup';

export interface NavPage {
  id: string;
  href: string;
  label: string;
  exact?: boolean;
  prefixes?: readonly string[];
  /** Hidden without this permission (visible to everyone who sees the module otherwise). */
  permission?: PermissionCode;
  /** Visible with ANY of these permissions — the same alternative the page checks itself. */
  anyOf?: readonly PermissionCode[];
  /** Group of the page; none = above the groups (the module overview). */
  group?: NavGroup;
  /**
   * The page belongs to Nastavení only for users who may change something there (any of these);
   * everyone else who may read it finds it under Evidence, labelled read-only (doc 027 §2).
   */
  setupWith?: readonly PermissionCode[];
  /** Set by visibleModules: the page is listed for reading only (no setup permission). */
  readOnly?: boolean;
  /**
   * Views inside the page (its tabs, doc 042): the page links to the first view the user may open
   * and is active on all of them. Each view keeps its own URL and permission.
   */
  views?: readonly NavView[];
  /** Listed apart from the work pages, at the end of the strip (a module's settings, doc 042). */
  aside?: boolean;
}

export interface NavView {
  id: string;
  href: string;
  label: string;
  permission: PermissionCode;
}

export interface NavModule {
  id: 'sales' | 'finance' | 'warehouse' | 'production' | 'hotels' | 'dispatch' | 'admin';
  /**
   * Obchod (doc 034: before a hotel is a customer, apart from operations), the operational
   * modules ("Provoz") or the administration section ("Správa").
   */
  section: 'sales' | 'finance' | 'operations' | 'administration';
  label: string;
  href: string;
  description: string;
  /** Any one of these is required to see the module at all. */
  permissions: readonly PermissionCode[];
  pages: readonly NavPage[];
}

const w = shellCs.modules.warehouse;
const p = shellCs.modules.production;
const h = shellCs.modules.hotels;
const d = shellCs.modules.dispatch;
const s = shellCs.modules.sales;
const f = shellCs.modules.finance;

/** Any of these opens Finance (its overview); each page and block checks its own. */
export const FINANCE_PERMISSIONS = [
  'finance:documents_read',
  'finance:billing_read',
  'finance:invoices_read',
  'finance:bank_read',
  'finance:issuer_manage',
] as const satisfies readonly PermissionCode[];

export const MODULES: readonly NavModule[] = [
  {
    // Obchod — hotel acquisition (doc 034): company-wide, no site; visibility by ownership (API).
    id: 'sales',
    section: 'sales',
    permissions: ['sales:work'],
    label: s.label,
    href: '/sales',
    description: s.description,
    pages: [
      {
        id: 'overview',
        href: '/sales',
        label: s.pages.overview,
        exact: true,
        permission: 'sales:work',
      },
      {
        id: 'prospects',
        href: '/sales/prospects',
        label: s.pages.prospects,
        permission: 'sales:work',
      },
      { id: 'tasks', href: '/sales/tasks', label: s.pages.tasks, permission: 'sales:work' },
      {
        id: 'calendar',
        href: '/sales/calendar',
        label: s.pages.calendar,
        permission: 'sales:work',
      },
      // The owner's view of everyone's work (sales:manage).
      { id: 'results', href: '/sales/results', label: s.pages.results, permission: 'sales:manage' },
      // Provize (doc 068, PR 1a): own terms for sales:work; Nastavení for the admin.
      {
        id: 'commissions',
        href: '/sales/commissions',
        label: s.pages.commissions,
        permission: 'sales:work',
      },
    ],
  },
  {
    // Finance (doc 039–041; navigation doc 042): company-wide, no site. Five work pages, two of
    // them with views; the settings of our company apart. Every former URL stays valid.
    id: 'finance',
    section: 'finance',
    permissions: FINANCE_PERMISSIONS,
    label: f.label,
    href: '/finance',
    description: f.description,
    pages: [
      {
        id: 'overview',
        href: '/finance',
        label: f.pages.overview,
        exact: true,
        anyOf: FINANCE_PERMISSIONS,
      },
      {
        id: 'invoices',
        href: '/finance/invoices',
        prefixes: ['/finance/billing'],
        label: f.pages.invoices,
        anyOf: ['finance:invoices_read', 'finance:billing_read'],
        views: [
          {
            id: 'invoices',
            href: '/finance/invoices',
            label: f.views.invoices,
            permission: 'finance:invoices_read',
          },
          {
            id: 'billing',
            href: '/finance/billing',
            label: f.views.billing,
            permission: 'finance:billing_read',
          },
          {
            id: 'customers',
            href: '/finance/billing/customers',
            label: f.views.customers,
            permission: 'finance:billing_read',
          },
        ],
      },
      {
        id: 'documents',
        href: '/finance/documents',
        label: f.pages.documents,
        permission: 'finance:documents_read',
      },
      {
        id: 'bank',
        href: '/finance/bank',
        prefixes: ['/finance/payments'],
        label: f.pages.bank,
        anyOf: ['finance:bank_read', 'finance:invoices_read'],
        views: [
          {
            id: 'bank',
            href: '/finance/bank',
            label: f.views.bank,
            permission: 'finance:bank_read',
          },
          {
            id: 'payments',
            href: '/finance/payments',
            label: f.views.payments,
            permission: 'finance:invoices_read',
          },
        ],
      },
      {
        id: 'exports',
        href: '/finance/exports',
        label: f.pages.exports,
        permission: 'finance:documents_read',
      },
      {
        id: 'result',
        href: '/finance/result',
        label: f.pages.result,
        permission: 'finance:cost_rates_read',
      },
      {
        id: 'offerQuote',
        href: '/finance/offer-quote',
        label: f.pages.offerQuote,
        permission: 'finance:cost_rates_read',
      },
      {
        id: 'settings',
        href: '/finance/settings/company',
        prefixes: ['/finance/settings'],
        label: f.pages.settings,
        anyOf: ['finance:issuer_manage', 'finance:billing_read', 'finance:cost_rates_read'],
        views: [
          {
            id: 'company',
            href: '/finance/settings/company',
            label: f.views.company,
            permission: 'finance:issuer_manage',
          },
          {
            id: 'prices',
            href: '/finance/settings/prices',
            label: f.views.prices,
            permission: 'finance:billing_read',
          },
          {
            id: 'costRates',
            href: '/finance/settings/cost-rates',
            label: f.views.costRates,
            permission: 'finance:cost_rates_read',
          },
          {
            id: 'economics',
            href: '/finance/settings/economics',
            label: f.views.economics,
            permission: 'finance:cost_rates_read',
          },
          {
            id: 'transportRates',
            href: '/finance/settings/transport-rates',
            label: f.views.transportRates,
            permission: 'finance:cost_rates_read',
          },
          {
            id: 'transportRoutes',
            href: '/finance/settings/transport-routes',
            label: f.views.transportRoutes,
            permission: 'finance:cost_rates_read',
          },
        ],
        aside: true,
      },
    ],
  },
  {
    id: 'warehouse',
    section: 'operations',
    permissions: ['inventory:read', 'inventory:stock_summary'],
    label: w.label,
    href: '/warehouse',
    description: w.description,
    pages: [
      {
        // Zásoby (owner 2026-11-16): one list for the warehouse (inventory:read) and the planning
        // view (inventory:stock_summary); /warehouse/stock and /warehouse/availability redirect here.
        id: 'overview',
        href: '/warehouse',
        label: w.pages.overview,
        exact: true,
        anyOf: ['inventory:read', 'inventory:stock_summary'],
      },
      {
        id: 'new-receipt',
        href: '/warehouse/receipts/new',
        label: w.pages.newReceipt,
        permission: 'inventory:receive',
      },
      {
        id: 'receipts',
        href: '/warehouse/receipts',
        label: w.pages.receipts,
        permission: 'inventory:read',
      },
      {
        id: 'movements',
        href: '/warehouse/movements',
        label: w.pages.movements,
        permission: 'inventory:read',
      },
      {
        id: 'suppliers',
        href: '/warehouse/suppliers',
        label: w.pages.suppliers,
        permission: 'inventory:read',
      },
    ],
  },
  {
    id: 'production',
    section: 'operations',
    // The company-wide catalogue (doc 023) is part of Výroba, readable without production access:
    // a catalogue-only user sees just that page (issue #17).
    // Bedny (physical crates, doc 025 A1) are readable by warehouse roles as well.
    permissions: [
      'production:read',
      'catalog:read',
      'crates:read',
      'production:fill',
      'production:label_apply',
      'production:workstations_manage',
      'returns:receive',
    ],
    label: p.label,
    href: '/production',
    description: p.description,
    pages: [
      {
        id: 'overview',
        href: '/production',
        label: p.pages.overview,
        exact: true,
        permission: 'production:read',
      },
      {
        id: 'station',
        href: '/production/station',
        label: p.pages.station,
        group: 'work',
        // The station page admits either mode (issue #11 UI-15).
        anyOf: ['production:label_apply', 'production:fill'],
      },
      {
        // Oběh lahví (owner 2026-11-09): Příjem vratek and Po mytí of the active site in one
        // place; the former warehouse URLs redirect here (next.config.ts).
        id: 'cycle',
        href: '/production/cycle',
        label: p.pages.cycle,
        group: 'work',
        permission: 'returns:receive',
      },
      {
        id: 'crates',
        href: '/production/crates',
        label: p.pages.crates,
        group: 'records',
        permission: 'crates:read',
      },
      {
        id: 'bottles',
        href: '/bottles',
        label: p.pages.bottles,
        prefixes: ['/batches'],
        group: 'records',
        permission: 'production:read',
      },
      {
        id: 'setup',
        href: '/production/setup',
        label: p.pages.setup,
        group: 'setup',
        anyOf: ['production:workstations_manage', 'catalog:product_manage'],
      },
      {
        id: 'workstations',
        href: '/production/workstations',
        label: p.pages.workstations,
        group: 'setup',
        permission: 'production:workstations_manage',
      },
      {
        id: 'catalog',
        href: '/production/catalog',
        label: p.pages.catalog,
        group: 'setup',
        permission: 'catalog:read',
        setupWith: ['catalog:product_manage', 'catalog:recipe_approve'],
      },
      {
        id: 'templates',
        href: '/label-templates',
        label: p.pages.templates,
        group: 'setup',
        permission: 'production:read',
        setupWith: ['production:templates_manage'],
      },
    ],
  },
  {
    // Hotel master data (doc 028); company-wide.
    // Zákazníci (owner 2026-12-19, revize-3): the group of today's Hotely. Its link opens the hotel
    // list directly (no type choice); the pages, URLs (/hotels…) and permissions are unchanged.
    // Beside hotels (ADR 0053): facilities and their types, each under facilities:* only.
    id: 'hotels',
    section: 'operations',
    permissions: ['hotels:read', 'facilities:read', 'facilities:types_manage'],
    label: h.label,
    href: '/hotels',
    description: h.description,
    pages: [
      // The owner's design (2026-12-20): the tabs are Obsluhovaná místa, Účty portálu and Typy
      // zařízení. Creating a hotel or a facility is an action at the list's title, not a tab;
      // their pages (/hotels/new, /hotels/facilities/new) stay under Obsluhovaná místa.
      {
        id: 'list',
        href: '/hotels',
        label: h.pages.list,
        anyOf: ['hotels:read', 'facilities:read'],
      },
      // Hotel portal accounts (never internal users) and their grants.
      {
        id: 'users',
        href: '/hotels/users',
        label: h.pages.users,
        permission: 'identity:portal_grants_manage',
      },
      {
        id: 'types',
        href: '/hotels/types',
        label: h.pages.types,
        permission: 'facilities:types_manage',
      },
    ],
  },
  {
    // Orders of the active site and their picking (doc 028) — no carrier or delivery yet.
    id: 'dispatch',
    section: 'operations',
    permissions: ['orders:read'],
    label: d.label,
    href: '/dispatch',
    description: d.description,
    pages: [
      { id: 'orders', href: '/dispatch', label: d.pages.orders, permission: 'orders:read' },
      {
        id: 'new',
        href: '/dispatch/orders/new',
        label: d.pages.new,
        permission: 'orders:manage',
      },
      // Pickup orders at the carrier (doc 029 §11).
      {
        id: 'pickups',
        href: '/dispatch/pickups',
        label: d.pages.pickups,
        permission: 'shipments:read',
      },
    ],
  },
  {
    id: 'admin',
    section: 'administration',
    permissions: ['identity:users_read', 'sites:manage', 'carriers:connections_manage'],
    label: identityCs.admin.module,
    href: '/admin/users',
    description: identityCs.admin.subtitle,
    pages: [
      {
        id: 'users',
        href: '/admin/users',
        label: identityCs.admin.nav,
        permission: 'identity:users_read',
      },
      {
        id: 'roles',
        href: '/admin/roles',
        label: identityCs.roles_admin.nav,
        permission: 'identity:users_read',
      },
      {
        id: 'sites',
        href: '/admin/sites',
        label: identityCs.sites_admin.nav,
        permission: 'sites:manage',
      },
      {
        id: 'carriers',
        href: '/admin/carriers',
        label: carriersCs.connections.nav,
        permission: 'carriers:connections_manage',
      },
    ],
  },
];

export type WarehousePageId = 'overview' | 'new-receipt' | 'receipts' | 'movements' | 'suppliers';
export type ProductionPageId =
  | 'overview'
  | 'bottles'
  | 'templates'
  | 'station'
  | 'cycle'
  | 'crates'
  | 'workstations'
  | 'catalog'
  | 'setup';
export type AdminPageId = 'users' | 'roles' | 'sites' | 'carriers';
export type HotelsPageId = 'list' | 'new' | 'newFacility' | 'types' | 'users';
/** Finance (doc 042): one strip of work pages, the settings apart; views inside two pages. */
export type FinancePageId =
  'overview' | 'invoices' | 'documents' | 'bank' | 'exports' | 'result' | 'offerQuote' | 'settings';
export type FinanceViewId =
  | 'invoices'
  | 'billing'
  | 'customers'
  | 'bank'
  | 'payments'
  | 'company'
  | 'prices'
  | 'costRates'
  | 'economics'
  | 'transportRates'
  | 'transportRoutes';
export type DispatchPageId = 'orders' | 'new' | 'pickups';
export type SalesPageId =
  'overview' | 'prospects' | 'tasks' | 'calendar' | 'results' | 'commissions';

/**
 * The modules and pages the signed-in user may open, filtered by the permissions the API reports
 * for the user (`/api/auth/me`). Hiding a link is never the security boundary: the API enforces
 * every permission on its own, and pages check again on the server.
 */
export function visibleModules(permissions: ReadonlySet<string> | readonly string[]): NavModule[] {
  const has = (p: string) =>
    permissions instanceof Set
      ? permissions.has(p)
      : (permissions as readonly string[]).includes(p);
  return MODULES.filter((m) => m.permissions.some(has)).flatMap((m) => {
    const pages = m.pages
      .filter(
        (page) =>
          (!page.permission || has(page.permission)) && (!page.anyOf || page.anyOf.some(has)),
      )
      .map((page): NavPage => {
        if (page.views) {
          // Views the user may open; the page links to the first of them.
          const views = page.views.filter((v) => has(v.permission));
          page = { ...page, views, href: views[0]?.href ?? page.href };
        }
        if (!page.setupWith || page.setupWith.some(has)) return page;
        // Readable, nothing to set up: listed under Evidence, read-only (doc 027 §2–3).
        return { ...page, group: 'records', readOnly: true };
      });
    // The module link opens the first page the user may see (e.g. SALES: availability only).
    return pages.length > 0 ? [{ ...m, href: pages[0]!.href, pages }] : [];
  });
}

const within = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Length of the longest path of `page` matching `pathname` (0: no match). */
function matchLength(page: NavPage, pathname: string): number {
  if (page.exact) return pathname === page.href ? page.href.length : 0;
  return Math.max(
    0,
    ...[page.href, ...(page.prefixes ?? [])]
      .filter((prefix) => within(pathname, prefix))
      .map((prefix) => prefix.length),
  );
}

/** The module and page a URL belongs to (most specific match), or nulls for the overview. */
export function locate(
  pathname: string,
  modules: readonly NavModule[] = MODULES,
): { module: NavModule | null; page: NavPage | null } {
  let best: { module: NavModule; page: NavPage; length: number } | null = null;
  for (const m of modules) {
    for (const page of m.pages) {
      const length = matchLength(page, pathname);
      if (length > (best?.length ?? 0)) best = { module: m, page, length };
    }
  }
  return best ? { module: best.module, page: best.page } : { module: null, page: null };
}

export function moduleById(id: NavModule['id']): NavModule {
  return MODULES.find((m) => m.id === id)!;
}
