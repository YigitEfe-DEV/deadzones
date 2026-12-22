import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import basicSsl from '@vitejs/plugin-basic-ssl';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * After the build, write sw.js listing every emitted file. The payer opens
 * it once while online during setup; from then on the app starts from its
 * home-screen icon in airplane mode, served entirely from this cache.
 */
function precacheServiceWorker(): Plugin {
  let outDir = 'dist';
  // The front page has its own film, fonts and 3D. A payer's phone must not download
  // them to work offline, so whatever only the front page uses stays out of the cache.
  const landingOnly = new Set<string>(['index.html']);
  return {
    name: 'deadzone-precache',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    generateBundle(_options, bundle) {
      const reach = (roots: string[]) => {
        const seen = new Set<string>();
        const visit = (name: string) => {
          if (seen.has(name)) return;
          seen.add(name);
          const item = bundle[name];
          if (item?.type !== 'chunk') return;
          for (const next of [...item.imports, ...item.dynamicImports]) visit(next);
          for (const css of item.viteMetadata?.importedCss ?? []) seen.add(css);
          for (const asset of item.viteMetadata?.importedAssets ?? []) seen.add(asset);
        };
        roots.forEach(visit);
        return seen;
      };
      const entries = Object.values(bundle).filter((b) => b.type === 'chunk' && b.isEntry).map((b) => ({ file: b.fileName, name: b.name }));
      const apps = reach(entries.filter((e) => e.name !== 'index').map((e) => e.file));
      for (const f of reach(entries.filter((e) => e.name === 'index').map((e) => e.file))) if (!apps.has(f)) landingOnly.add(f);
      for (const f of Object.keys(bundle)) if (/\.woff2?$/.test(f)) landingOnly.add(f);
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const abs = join(dir, name);
          if (statSync(abs).isDirectory()) walk(abs);
          else {
            const file = relative(outDir, abs).split('\\').join('/');
            if (file !== 'sw.js' && !file.startsWith('site/') && !landingOnly.has(file)) files.push(file);
          }
        }
      };
      walk(outDir);
      const hash = createHash('sha256');
      for (const f of files.sort()) hash.update(f).update(readFileSync(join(outDir, f)));
      const urls = [...files.map((f) => './' + f.replace(/(^|\/)index\.html$/, '$1')), ...files.filter((f) => f.endsWith('index.html')).map((f) => './' + f)];
      const sw = `const CACHE = 'deadzone-${hash.digest('hex').slice(0, 12)}';
const FILES = ${JSON.stringify([...new Set(urls)])};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // ignoreVary: a host that sends Vary: Origin would otherwise miss the cache for crossorigin module scripts.
  e.respondWith(caches.match(e.request, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(e.request)));
});
`;
      writeFileSync(join(outDir, 'sw.js'), sw);
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  // Relative, so the same build works on GitHub Pages under /deadzones/ and on any static host.
  base: './',
  // HTTPS on the dev server so a phone on the LAN gets camera access; preview stays plain HTTP on localhost.
  plugins: [command === 'serve' && !isPreview ? basicSsl() : null, precacheServiceWorker()],
  build: {
    target: 'es2022',
    rollupOptions: {
      input: { index: 'index.html', payer: 'payer/index.html', merchant: 'merchant/index.html' },
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    // Always the full reporter, so `npm test` prints the TAKEOVER line in every environment.
    reporters: ['default'],
  },
}));
