'use client';

import { useT } from '@/i18n/client';

/** Any failure without data (a contract unavailable): said plainly, nothing broader shown. */
export default function PortalError() {
  const L = useT();
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-3 px-4 py-10">
      <h1 className="text-xl font-semibold">{L.brand}</h1>
      <p role="alert" className="text-sm">
        {L.unavailable}
      </p>
    </div>
  );
}
