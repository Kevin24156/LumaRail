import Link from 'next/link';
import { Gallery } from '@/components/gallery';
import { getGallery, JOB_STATUSES } from '@/lib/studio-data';
import { studioConfig } from '@/lib/studio-config';

export const metadata = { title: 'Gallery' };
export default async function GalleryPage({ searchParams }: { searchParams: Promise<{ page?: string; status?: string }> }) {
  const params = await searchParams;
  const filter = JOB_STATUSES.find((value) => value === params.status);
  const number = Number(params.page);
  const page = Number.isSafeInteger(number) && number > 0 && number <= 100000 ? number : 1;
  const result = await getGallery(page, filter);
  return <><div className="page-heading"><div><h1>Your gallery</h1><p>Revisit your shots and follow generation progress.</p></div><Link href="/create" className="button button-primary">+ New video</Link></div>{result.error ? <p className="notice error" role="alert">{result.error}</p> : <Gallery page={page} filter={filter ?? 'all'} hasNext={result.hasNext} items={result.items} ready={studioConfig().mutationsReady}/>}</>;
}
