'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const links = [{ href: '/dashboard', label: 'Dashboard', icon: '▦' }, { href: '/create', label: 'Create', icon: '+' }, { href: '/gallery', label: 'Gallery', icon: '▤' }];
export function StudioNav() {
  const path = usePathname();
  return <nav className="studio-nav" aria-label="Studio">{links.map((link) => <Link className={path === link.href ? 'active' : ''} aria-current={path === link.href ? 'page' : undefined} href={link.href} key={link.href}><span aria-hidden="true">{link.icon}</span>{link.label}</Link>)}</nav>;
}
