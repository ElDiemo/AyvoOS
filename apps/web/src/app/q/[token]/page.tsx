import {
  publicBottlePassportSchema,
  publicCrateSchema,
  publicWorkstationSchema,
} from '@ayvo/types';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { BottlePassport } from '@/components/passport/bottle-passport';
import { passportLanguageFrom } from '@/components/passport/passport-texts';
import { apiGetPublic } from '@/lib/api';
// Static imports: served under /_next/static, the only static path the public QR edge passes.
import bottle from '../../../../public/brand/ayvo-bottle-illustration.svg';
import hairBodyWash from '../../../../public/brand/ayvo-hair-body-wash.webp';
import wordmark from '../../../../public/brand/ayvo-wordmark.svg';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'AYVO' };

/**
 * Public QR target. A bottle token shows the bottle passport (whitelisted public DTO: no internal
 * ids, no operator, warehouse or hotel data, no CO2e — doc 011). A crate token shows only that
 * this is a returnable AYVO crate (doc 020 §3.4): no code, site, hotel, contents or history. A
 * workstation token shows only "Internal AYVO mark" (doc 026).
 *
 * The bottle passport is English by default and Czech for a browser that prefers Czech
 * (Accept-Language — the QR edge passes no query string or cookie), with an in-page switch.
 */
export default async function PublicQrPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Every QR token is 22 base64url characters (ADR 0014): anything else is not looked up.
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) notFound();
  const path = encodeURIComponent(token);
  const passport = await apiGetPublic(`public/bottles/${path}`, publicBottlePassportSchema);
  const crate = passport ? null : await apiGetPublic(`public/crates/${path}`, publicCrateSchema);
  const station =
    passport || crate
      ? null
      : await apiGetPublic(`public/workstations/${path}`, publicWorkstationSchema);
  if (!passport && !crate && !station) notFound();
  if (passport) {
    const language = passportLanguageFrom((await headers()).get('accept-language'));
    return (
      <BottlePassport
        passport={passport}
        initialLanguage={language}
        wordmarkSrc={wordmark.src}
        bottleSrc={bottle.src}
        photoSrcs={{ 'hair-body-wash': hairBodyWash.src }}
      />
    );
  }
  return (
    <main
      lang="en"
      className="flex min-h-screen items-center justify-center bg-stone-100 px-6 py-16"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-10 text-center shadow-sm ring-1 ring-stone-200">
        <p className="text-2xl font-semibold tracking-[0.35em] text-stone-900">AYVO</p>
        {station ? (
          <h1 className="mt-10 text-lg font-medium" data-testid="public-internal">
            Internal AYVO mark
          </h1>
        ) : (
          <>
            <h1 className="mt-10 text-lg font-medium" data-testid="public-crate">
              Returnable AYVO crate
            </h1>
            <p className="mt-2 text-sm text-stone-600">Property of AYVO. This crate is reused.</p>
          </>
        )}
      </div>
    </main>
  );
}
