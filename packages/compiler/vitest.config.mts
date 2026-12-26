import { configDefaults, defineConfig } from 'vitest/config';

/**
 * Specs which run real Git or a script. On a loaded runner one of them can take
 * longer than the 5 s that keeps a hanging unit spec visible, so they get their own timeout.
 * Name a new spec like that `*.integration.spec.ts` and it lands here by itself.
 *
 * `include` sits in the unit project only: with `extends: true` the root `include` would be
 * merged into this list and every spec would run twice.
 */
const INTEGRATION_SPECS = [
  '{src,tests}/**/*.integration.spec.ts',
  'src/__tests__/hooks-targets.smoke.spec.ts',
  'src/__tests__/project-root-isolation.spec.ts',
];

/** Long enough for a slow runner, short enough that a real hang still ends the job. */
const INTEGRATION_TIMEOUT_MS = 60_000;

export default defineConfig(() => ({
  resolve: {
    tsconfigPaths: true,
  },
  root: __dirname,
  cacheDir: '../../node_modules/.vite/packages/compiler',
  test: {
    name: 'compiler',
    watch: false,
    globals: true,
    environment: 'node',
    reporters: ['default', 'junit'],
    outputFile: {
      junit: '../../coverage/packages/compiler/test-report.junit.xml',
    },
    coverage: {
      reportsDirectory: '../../coverage/packages/compiler',
      provider: 'v8' as const,
    },
    projects: [
      {
        extends: true as const,
        test: {
          name: 'compiler',
          include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
          exclude: [...configDefaults.exclude, ...INTEGRATION_SPECS],
        },
      },
      {
        extends: true as const,
        test: {
          name: 'compiler-integration',
          include: INTEGRATION_SPECS,
          testTimeout: INTEGRATION_TIMEOUT_MS,
          hookTimeout: INTEGRATION_TIMEOUT_MS,
        },
      },
    ],
  },
}));
