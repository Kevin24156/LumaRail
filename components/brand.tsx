import Link from 'next/link';

export function Brand() {
  return <Link className="brand" href="/" aria-label="LumaRail home"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span><span>Luma<span className="brand-accent">Rail</span></span></Link>;
}
