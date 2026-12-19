import Link from 'next/link';
import { Brand } from '@/components/brand';
export default function NotFound() { return <main className="not-found"><Brand/><h1>Frame not found.</h1><p>This page has moved or doesn&apos;t exist.</p><Link className="button button-primary" href="/">Return home</Link></main>; }
