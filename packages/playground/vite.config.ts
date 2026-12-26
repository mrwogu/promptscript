/// <reference types='vitest' />
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';
// The config is loaded before any package is built, so it reads the source of core
// eslint-disable-next-line @nx/enforce-module-boundaries
import { TARGET_DEFINITIONS, isPromptTarget } from '../core/src/target-catalog.js';

// Read version from CLI package.json (source of truth for releases)
const cliPackagePath = resolve(__dirname, '../cli/package.json');
const cliPackage = JSON.parse(readFileSync(cliPackagePath, 'utf-8')) as { version: string };

// The page meta names the number of agents, so it follows the target catalog
const codingTargets = Object.keys(TARGET_DEFINITIONS).filter((name) => !isPromptTarget(name));

const fsShim = resolve(__dirname, '../browser-compiler/src/shims/fs.ts');
const pathShim = resolve(__dirname, '../browser-compiler/src/shims/path.ts');

export default defineConfig(({ mode }) => ({
  root: __dirname,
  base: './',
  cacheDir: '../../node_modules/.vite/packages/playground',
  plugins: [
    react(),
    nxReadySignal(),
    {
      name: 'page-meta',
      transformIndexHtml: (html: string) =>
        html.replaceAll('%CODING_TARGETS%', String(codingTargets.length)),
    },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(cliPackage.version),
  },
  resolve: {
    tsconfigPaths: true,
    alias: {
      // Provide browser shims for Node.js modules used by dependencies
      fs: fsShim,
      path: pathShim,
      // The dev server does not tree-shake, so it also loads the prefixed imports.
      // Specs read files through them.
      ...(mode === 'test' ? {} : { 'node:fs': fsShim, 'node:path': pathShim }),
    },
  },
  build: {
    outDir: '../../dist/packages/playground',
    emptyOutDir: true,
    reportCompressedSize: true,
    commonjsOptions: {
      transformMixedEsModules: true,
    },
  },
  server: {
    port: 4200,
    host: 'localhost',
  },
  preview: {
    port: 4300,
    host: 'localhost',
  },
  test: {
    name: 'playground',
    watch: false,
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/__tests__/setup.ts'],
    // Node 25 and newer have a `localStorage` of their own, which hides the one of jsdom
    execArgv: ['--no-experimental-webstorage'],
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../coverage/packages/playground',
      provider: 'v8' as const,
    },
  },
}));
