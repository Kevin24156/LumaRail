import { CreateForm } from '@/components/create-form';
import { getProfile } from '@/lib/studio-data';
import { studioConfig } from '@/lib/studio-config';

export const metadata = { title: 'Create video' };
export default async function CreatePage() {
  const [profile, config] = await Promise.all([getProfile(), studioConfig()]);
  return <><div className="page-heading"><div><h1>Compose a shot</h1><p>Shape your scene, choose movement, and create a video.</p></div></div>{profile.error && <p role="alert" className="notice error">{profile.error}</p>}<CreateForm demo={config.demo} ready={config.mutationsReady} balance={profile.balance}/></>;
}
