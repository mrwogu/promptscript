import { defineConfig } from 'vitest/config';
import { testProjects } from '../../vitest.projects.mjs';

/** Specs which run real Git or serve a repository. On a loaded runner they can pass 5 s. */
const INTEGRATION_SPECS = [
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
    projects: testProjects('resolver', INTEGRATION_SPECS),
  },
}));
