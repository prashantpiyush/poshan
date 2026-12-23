import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

const version = (p: string) => JSON.parse(readFileSync(new URL(`./node_modules/${p}/package.json`, import.meta.url), 'utf8')).version as string;

// GitHub Pages cannot send security headers, so the policy is a <meta> tag. Production only: the dev server needs inline scripts.
const CSP = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data: https://*.openfoodfacts.org",
  "connect-src 'self' https://world.openfoodfacts.org", "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');

export default defineConfig({
  base: './',
  define: { __OCR_VERSION__: JSON.stringify(`${version('onnxruntime-web')}-${version('@gutenye/ocr-models')}`) },
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] }, // its engine is served from public/ocr instead of being bundled
  worker: { format: 'es' },
  build: { target: ['es2022', 'safari16'], chunkSizeWarningLimit: 700 },
  plugins: [
    react(),
    tailwindcss(),
    { name: 'csp', apply: 'build', transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }] },
    VitePWA({
      registerType: 'prompt', // the user chooses when to update, so a half-filled form is never lost
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: './', name: 'Poshan', short_name: 'Poshan', description: 'Indian Food Diary',
        start_url: './', scope: './', display: 'standalone', orientation: 'any', lang: 'en-IN', background_color: '#f7f8f7', theme_color: '#ffffff', categories: ['health', 'food'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [{ name: 'Scan barcode', url: './#/scan' }, { name: 'Trends', url: './#/trends' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,wasm,woff2}'],
        globIgnores: ['ocr/**'],
        maximumFileSizeToCacheInBytes: 3_000_000,
        cleanupOutdatedCaches: true, // removes old app files only; IndexedDB is never touched
        runtimeCaching: [
          { urlPattern: /\/ocr\//, handler: 'CacheFirst', options: { cacheName: 'ocr-engine', cacheableResponse: { statuses: [200] } } },
          { urlPattern: /^https:\/\/images\.openfoodfacts\.org\//, handler: 'CacheFirst', options: { cacheName: 'product-images', expiration: { maxEntries: 200, purgeOnQuotaError: true }, cacheableResponse: { statuses: [0, 200] } } },
        ],
      },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'] },
});
