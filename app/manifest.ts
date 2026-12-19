import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/', name: 'LumaRail — AI video studio', short_name: 'LumaRail',
    description: 'Direct moving shots from a text idea or a still image.',
    start_url: '/', scope: '/', display: 'standalone', orientation: 'any',
    background_color: '#101114', theme_color: '#101114', lang: 'en',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
