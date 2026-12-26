import { configDefaults, defineConfig } from 'vitest/config';

/**
 * Specs which run real Git or serve a repository. On a loaded runner one of them can take
 * longer than the 5 s that keeps a hanging unit spec visible, so they get their own timeout.
 * Name a new spec like that `*.integration.spec.ts` and it lands here by itself.
 *
 * `include` sits in the unit project only: with `extends: true` the root `include` would be
 * merged into this list and every spec would run twice.
 */
const INTEGRATION_SPECS = [
  '{src,tests}/**/*.integration.spec.ts',
  'src/__tests__/git-environment.spec.ts',
  'src/__tests__/git-registry-ref-cache.spec.ts',
  'src/__tests__/git-registry-token-scope.spec.ts',
  'src/__tests__/registry-bounds.spec.ts',
  'src/__tests__/registry-checkout-reads.spec.ts',
  'src/__tests__/registry-resolution.spec.ts',
  'src/__tests__/registry-statements.spec.ts',
  'src/__tests__/repository-secrets.spec.ts',
  'src/__tests__/resolver-hash-coverage.spec.ts',
  'src/__tests__/vendor-manifest.spec.ts',
  'src/__tests__/vendor-manifest-git-command.spec.ts',
];

/** Long enough for a slow runner, short enough that a real hang still ends the job. */
const INTEGRATION_TIMEOUT_MS = 60_000;

export default defineConfig(() => ({
  resolve: {
    tsconfigPaths: true,
  },
  root: __dirname,
  cacheDir: '../../node_modules/.vite/packages/resolver',
  test: {
    name: 'resolver',
    watch: false,
    globals: true,
    environment: 'node',
    reporters: ['default', 'junit'],
    outputFile: {
      junit: '../../coverage/packages/resolver/test-report.junit.xml',
    },
    coverage: {
      reportsDirectory: '../../coverage/packages/resolver',
      provider: 'v8' as const,
    },
    projects: [
      {
        extends: true as const,
        test: {
          name: 'resolver',
          include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
          exclude: [...configDefaults.exclude, ...INTEGRATION_SPECS],
        },
      },
      {
        extends: true as const,
        test: {
          name: 'resolver-integration',
          include: INTEGRATION_SPECS,
          testTimeout: INTEGRATION_TIMEOUT_MS,
          hookTimeout: INTEGRATION_TIMEOUT_MS,
        },
      },
    ],
  },
}));
