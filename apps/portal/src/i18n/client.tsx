'use client';

import { createContext, useContext } from 'react';
import { DICTS, type PortalLanguage } from './index';

const LanguageContext = createContext<PortalLanguage>('cs');

/** Gives client components the request's language (only its code crosses to the client). */
export function LanguageProvider({
  lang,
  children,
}: {
  lang: PortalLanguage;
  children: React.ReactNode;
}) {
  return <LanguageContext.Provider value={lang}>{children}</LanguageContext.Provider>;
}

/** The texts for client components. */
export function useT() {
  return DICTS[useContext(LanguageContext)];
}

/** The request's language code (for client components that show or change it). */
export function useLang(): PortalLanguage {
  return useContext(LanguageContext);
}
