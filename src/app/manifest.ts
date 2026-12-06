import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'GnosisLH',
    short_name: 'GnosisLH',
    description: 'Gnosis Learning Hub · Smart Tuition Management',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F5F7FA',
    theme_color: '#0B665A',
    icons: [
      { src: '/icons/placeholder-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/placeholder-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/placeholder-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
