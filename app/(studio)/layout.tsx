import { requireViewer } from '@/lib/auth';
import { Brand } from '@/components/brand';
import { StudioNav } from '@/components/studio-nav';
import { signOut } from '@/app/(auth)/actions';
import { studioConfig } from '@/lib/studio-config';

export const dynamic = 'force-dynamic';
export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireViewer();
  const { demo } = studioConfig();
  return <div className="studio-shell"><aside className="sidebar"><Brand/><StudioNav/><div className="sidebar-bottom"><div className="account-line"><div className="avatar">{(user.email || 'U')[0].toUpperCase()}</div><div className="account-email">{user.email}</div></div><form action={signOut}><button className="button button-secondary logout" type="submit">Sign out</button></form></div></aside><div className="studio-body"><header className="studio-top"><div className="mobile-brand"><Brand/></div><span className="top-title">Studio workspace</span><div className="top-actions"><span className="mode-pill"><span className="accent-dot"/>{demo ? 'Demo mode' : 'OpenRouter'}</span><form className="mobile-logout" action={signOut}><button className="button button-secondary" type="submit">Sign out</button></form></div></header><main className="studio-main">{children}</main></div></div>;
}
