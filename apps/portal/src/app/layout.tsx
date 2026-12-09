import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import './globals.css';
import { LanguageProvider } from '@/i18n/client';
import { getT, portalLanguage } from '@/i18n/server';

export async function generateMetadata(): Promise<Metadata> {
  const L = await getT();
  return {
    title: { default: L.brand, template: `%s – ${L.brand}` },
    robots: { index: false, follow: false },
  };
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

/**
 * Rendered per request: the nonce of the page's Content Security Policy (src/proxy.ts) is new on
 * every answer, so no page may be prerendered at build time.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const lang = await portalLanguage();
  return (
    <html lang={lang}>
      <body className="min-h-screen bg-stone-50 text-stone-900 antialiased">
        <LanguageProvider lang={lang}>{children}</LanguageProvider>
      </body>
    </html>
  );
}
