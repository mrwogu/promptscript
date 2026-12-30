import { defineConfig } from 'vitest/config';
import { packageTestConfig } from '../../vitest.projects.mjs';

/** Specs which run real Git or serve a repository. On a loaded runner they can pass 5 s. */
const INTEGRATION_SPECS = [
  'src/__tests__/git-environment.spec.ts',
  'src/__tests__/git-registry-ref-cache.spec.ts',
  'src/__tests__/git-registry-server-echo.spec.ts',
  'src/__tests__/git-registry-token-scope.spec.ts',
  'src/__tests__/registry-bounds.spec.ts',
  'src/__tests__/registry-cached-files.spec.ts',
  'src/__tests__/registry-checkout-reads.spec.ts',
  'src/__tests__/registry-resolution.spec.ts',
  'src/__tests__/registry-statements.spec.ts',
  'src/__tests__/repository-secrets.spec.ts',
  'src/__tests__/resolver-hash-coverage.spec.ts',
  'src/__tests__/vendor-manifest.spec.ts',
  'src/__tests__/vendor-manifest-git-command.spec.ts',
];

export default defineConfig(() =>
  packageTestConfig({ name: 'resolver', root: __dirname, integrationSpecs: INTEGRATION_SPECS })
);
