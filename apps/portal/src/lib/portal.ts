import 'server-only';
import {
  portalContractSchema,
  portalDeliveriesSchema,
  portalEsgSchema,
  portalHotelProfileSchema,
  portalHotelSchema,
  portalInvoicePageSchema,
  portalInvoiceSchema,
  portalSessionViewSchema,
} from '@ayvo/types';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { contractJson, PortalUnauthenticated } from './backend';
import { readCookie, SESSION_COOKIE } from './session';

/** The page's session, checked by the core now; none (or ended) → the sign-in page. */
export async function portalSession() {
  const session = await readCookie(SESSION_COOKIE);
  if (!session) redirect('/login');
  try {
    const view = await contractJson('core', 'session', portalSessionViewSchema, { session });
    return { token: session, view };
  } catch (error) {
    if (error instanceof PortalUnauthenticated) redirect('/login');
    throw error;
  }
}

/** The session's hotels operational today (invoice-only hotels are not among them); once per request. */
export const myHotels = cache((session: string) =>
  contractJson('core', 'hotels', z.array(portalHotelSchema), { session }),
);

/**
 * Whether the signed-in account has a hotel with operations today — the ESG section exists only
 * then (an invoice-only account never sees it). Fails closed: no session or no answer → false.
 */
export const hasOperations = cache(async (): Promise<boolean> => {
  const session = await readCookie(SESSION_COOKIE);
  if (!session) return false;
  try {
    return (await myHotels(session)).length > 0;
  } catch {
    return false;
  }
});
export const myHotel = (session: string, id: string) =>
  contractJson('core', `hotels/${encodeURIComponent(id)}`, portalHotelSchema, { session });
export const myHotelProfile = (session: string, id: string) =>
  contractJson('core', `hotels/${encodeURIComponent(id)}/profile`, portalHotelProfileSchema, {
    session,
  });
export const myContracts = (session: string, id: string) =>
  contractJson(
    'core',
    `hotels/${encodeURIComponent(id)}/contracts`,
    z.array(portalContractSchema),
    {
      session,
    },
  );
export const myDeliveries = (session: string, id: string) =>
  contractJson('core', `hotels/${encodeURIComponent(id)}/deliveries`, portalDeliveriesSchema, {
    session,
  });
export const myInvoices = (session: string, page: number) =>
  contractJson('finance', `invoices?page=${page}&pageSize=20`, portalInvoicePageSchema, {
    session,
  });
export const myInvoice = (session: string, id: string) =>
  contractJson('finance', `invoices/${encodeURIComponent(id)}`, portalInvoiceSchema, { session });

/** ESG of ONE named grant of the session and one period (the core checks the grant each time). */
export const myEsg = (session: string, grantId: string, from: string, to: string) =>
  contractJson(
    'core',
    `esg?grantId=${encodeURIComponent(grantId)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    portalEsgSchema,
    { session },
  );
