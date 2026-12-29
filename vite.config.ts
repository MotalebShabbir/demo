import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // Demo mode swaps the real Supabase client for a local fake one.
  resolve: {
    alias: mode === 'demo'
      ? [{ find: /^.*\/lib\/supabase\.ts$/, replacement: fileURLToPath(new URL('./src/lib/supabase.demo.ts', import.meta.url)) }]
      : [],
  },
  // A separate port keeps demo data apart from real data in the browser.
  server: mode === 'demo' ? { port: 5199, strictPort: true } : {},
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Our Agro',
        short_name: 'Our Agro',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        lang: 'en',
        background_color: '#ffffff',
        theme_color: '#14603f',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
}))
