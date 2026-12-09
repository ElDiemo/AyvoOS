import Link from 'next/link';
import wordmark from '@/assets/ayvo-wordmark.svg';
import { getT } from '@/i18n/server';
import { hasOperations } from '@/lib/portal';
import { LanguageSwitch } from './language-switch';
import { LogoutButton } from './logout-button';

/**
 * The signed-in portal: the AYVO header, who is signed in, and the finished sections only (no
 * placeholder for features that do not exist yet).
 */
export async function Shell({
  user,
  active,
  testInvoices,
  children,
}: {
  user: { displayName: string; email: string };
  active: 'hotels' | 'deliveries' | 'contracts' | 'invoices' | 'esg';
  testInvoices?: boolean;
  children: React.ReactNode;
}) {
  const L = await getT();
  const esg = await hasOperations();
  const link = (href: string, key: 'hotels' | 'deliveries' | 'contracts' | 'invoices' | 'esg') => (
    <Link
      href={href}
      aria-current={active === key ? 'page' : undefined}
      className={`-mb-px border-b-2 px-1 pt-2 pb-3 text-sm font-medium whitespace-nowrap ${
        active === key
          ? 'border-emerald-800 text-emerald-950'
          : 'border-transparent text-stone-600 hover:border-stone-300 hover:text-stone-900'
      }`}
    >
      {L.nav[key]}
    </Link>
  );
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 pt-4">
          <Link href="/" className="flex items-center gap-3" aria-label={L.brand}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG wordmark */}
            <img src={wordmark.src} alt="" width={86} height={25} className="h-6 w-auto" />
            <span className="text-[11px] font-medium tracking-[0.18em] text-stone-500 uppercase">
              {L.portalName}
            </span>
          </Link>
          <div className="flex min-w-0 items-center gap-3">
            <span className="min-w-0 truncate text-right text-xs text-stone-600" title={user.email}>
              <span className="font-medium text-stone-800">{user.displayName}</span>
              <span className="hidden sm:inline"> · {user.email}</span>
            </span>
            <LanguageSwitch />
            <LogoutButton />
          </div>
        </div>
        {/* Phones: the sections wrap onto a second line, so every one — the current one too — is
            whole on the screen (no clipped "E" for ESG); wider screens keep one line. */}
        <nav
          aria-label={L.nav.label}
          className="mx-auto mt-2 flex max-w-5xl flex-wrap gap-x-5 px-4 sm:flex-nowrap sm:gap-x-6"
        >
          {link('/', 'hotels')}
          {link('/deliveries', 'deliveries')}
          {link('/contracts', 'contracts')}
          {link('/invoices', 'invoices')}
          {esg && link('/esg', 'esg')}
        </nav>
      </header>
      {testInvoices && (
        <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900">
          {L.testBanner}
        </p>
      )}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
