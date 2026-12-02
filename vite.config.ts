import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function isValidPublicUrl(v?: string): boolean {
  const s = String(v || '').trim().toLowerCase();
  return (
    s.startsWith('https://') &&
    !s.includes('your-project-id') &&
    !s.includes('placeholder') &&
    !s.includes('example.com')
  );
}

function isValidPublicKey(v?: string): boolean {
  const s = String(v || '').trim();
  if (s.length < 25 || s.includes('...') || s.toLowerCase().includes('placeholder') || s.startsWith('sb_secret_')) {
    return false;
  }
  try {
    const parts = s.split('.');
    if (parts.length === 3) {
      const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
      if (payload?.role === 'service_role') return false;
    }
  } catch {
    // non-JWT publishable key
  }
  return true;
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const resolvedUrl =
    [env.VITE_SUPABASE_URL, env.SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_URL].find(isValidPublicUrl) || '';
  const resolvedAnonKey =
    [
      env.VITE_SUPABASE_ANON_KEY,
      env.SUPABASE_ANON_KEY,
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      env.SUPABASE_PUBLISHABLE_KEY,
    ].find(isValidPublicKey) || '';

  return {
    define: {
      ...(resolvedUrl ? { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(resolvedUrl.trim()) } : {}),
      ...(resolvedAnonKey ? { 'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(resolvedAnonKey.trim()) } : {}),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
        manifest: {
          id: '/',
          name: 'LUMAREEL — Concerts & Black Card',
          short_name: 'LUMAREEL',
          description: 'Billetterie officielle, concerts live et Black Card LUMAREEL CO.',
          theme_color: '#080808',
          background_color: '#080808',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve('.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
