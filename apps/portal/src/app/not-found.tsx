import Link from 'next/link';
import { getT } from '@/i18n/server';

export default async function NotFound() {
  const L = await getT();
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-3 px-4 py-10">
      <h1 className="text-xl font-semibold">{L.notFound.title}</h1>
      <Link href="/" className="text-sm underline">
        {L.notFound.back}
      </Link>
    </div>
  );
}
