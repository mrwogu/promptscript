import { defineConfig } from 'vitest/config';
import { testProjects } from '../../vitest.projects.mjs';

/** Specs which run a script or a real process. On a loaded runner they can pass 5 s. */
const INTEGRATION_SPECS = [
  'src/__tests__/hooks-targets.smoke.spec.ts',
  'src/__tests__/project-root-isolation.spec.ts',
];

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
    projects: testProjects('compiler', INTEGRATION_SPECS),
  },
}));
