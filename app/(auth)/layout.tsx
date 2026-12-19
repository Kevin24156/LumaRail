import { Brand } from '@/components/brand';
import Link from 'next/link';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <main className="auth-shell"><header className="site-header"><Brand/><Link className="nav-link" href="/">← Home</Link></header><div className="auth-content"><aside className="auth-art"><div className="auth-orb"/><p>Every story<br/>begins with <em>a frame.</em></p></aside><div className="auth-panel">{children}</div></div></main>;
}
