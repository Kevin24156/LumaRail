import type { Metadata, Viewport } from 'next';
import { ServiceWorkerRegistration } from '@/components/service-worker';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'LumaRail — AI video studio', template: '%s | LumaRail' },
  description: 'Turn a still frame or a text idea into a cinematic moving shot.',
  applicationName: 'LumaRail',
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'LumaRail', statusBarStyle: 'black-translucent' },
};
export const viewport: Viewport = { themeColor: '#101114', colorScheme: 'dark' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}<ServiceWorkerRegistration /></body></html>;
}
