import { defineConfig } from 'vitest/config';
import { testProjects } from '../../vitest.projects.mjs';

/**
 * Specs that compile in a temp project, run Git, the CLI or the output worker as a process,
 * or load the whole CLI module graph. On a loaded runner they can pass 5 s.
 */
const INTEGRATION_SPECS = [
  // A real compile, of a temp project or of the fixtures
  'src/__tests__/application-prompt-examples.spec.ts',
  'src/__tests__/application-prompts-guide.spec.ts',
  'src/__tests__/compile-config-target.spec.ts',
  'src/__tests__/explain-command.spec.ts',
  'src/__tests__/init-migrate-e2e.spec.ts',
  'src/__tests__/policy-engine-guide.spec.ts',
  'src/__tests__/prompt-bundle-parity.spec.ts',
  'src/__tests__/prompts-validation.spec.ts',
  'src/__tests__/runtime-contract.spec.ts',
  'src/commands/__tests__/check-policies.spec.ts',
  'src/commands/__tests__/validate-fix.spec.ts',
  'src/utils/__tests__/prompt-bundle-vectors.spec.ts',
  // Git, the CLI or the managed output worker as a child process
  'src/__tests__/bundle-smoke.spec.ts',
  'src/__tests__/managed-output-worker.spec.ts',
  'src/__tests__/update-check-smoke.spec.ts',
  'src/commands/approve/approve.spec.ts',
  'src/commands/approve/records.spec.ts',
  'src/commands/release/git.spec.ts',
  'src/commands/release/release-commands.spec.ts',
  'src/utils/__tests__/managed-output-worker-path.spec.ts',
  // The whole command graph on a cold import
  'src/__tests__/check-command.spec.ts',
  'src/__tests__/cli-flags.spec.ts',
  'src/__tests__/cli-guard-run.spec.ts',
  'src/__tests__/cli.spec.ts',
];

export default defineConfig(() => ({
  resolve: {
    tsconfigPaths: true,
  },
  root: __dirname,
  cacheDir: '../../node_modules/.vite/packages/cli',
  test: {
    name: 'cli',
    watch: false,
    globals: true,
    environment: 'node',
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../coverage/packages/cli',
      provider: 'v8' as const,
    },
    projects: testProjects('cli', INTEGRATION_SPECS),
  },
}));
