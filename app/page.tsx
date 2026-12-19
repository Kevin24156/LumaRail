import Link from 'next/link';
import { Brand } from '@/components/brand';

export default function Home() {
  return <main className="landing">
    <header className="site-header"><Brand /><nav aria-label="Main navigation"><Link className="nav-link" href="/dashboard">Dashboard</Link><Link className="button button-secondary" href="/sign-in">Sign in</Link></nav></header>
    <section className="hero page-width">
      <div className="hero-copy"><div className="eyebrow"><span className="accent-dot" /> AI video studio</div><h1>Make the<br />still <em>move.</em></h1><p>From a single image or a spark of an idea to a moving, cinematic shot. Direct the camera, set the mood, and bring your frame to life.</p><div className="hero-actions"><Link href="/create" className="button button-primary button-large">Create video <span aria-hidden="true">↗</span></Link><Link href="/dashboard" className="button button-text">Open studio →</Link></div></div>
      <div className="hero-visual" aria-label="Abstract cinematic viewfinder illustration" role="img"><div className="film-scene"><div className="film-sun"/><div className="film-hill far"/><div className="film-hill near"/><div className="film-road"/><div className="film-grain"/><div className="viewfinder"><span/><span/><span/><span/></div><div className="film-caption"><span className="accent-dot" /> Motion study <span>16:9</span></div></div><div className="film-strip"><span>01 · SOURCE</span><div className="strip-progress"><i/><i/><i/><i/><i/><i/></div><span>02 · MOTION</span></div></div>
    </section>
    <section className="method page-width" aria-label="How it works"><article><span className="method-icon">◈</span><h2>Start with a frame</h2><p>Upload a photo or describe your imagined scene.</p></article><article><span className="method-icon">⟳</span><h2>Direct the movement</h2><p>Choose a camera move, frame size and cinematic mood.</p></article><article><span className="method-icon">▷</span><h2>Make it yours</h2><p>Generate, revisit and download your videos in your private gallery.</p></article></section>
    <footer className="site-footer page-width"><Brand /><span>Made for moving stories.</span><Link href="/sign-up">Create an account →</Link></footer>
  </main>;
}
