import { defineConfig } from 'vitest/config';
import { packageTestConfig } from '../../vitest.projects.mjs';

/** Specs which run a script or a real process. On a loaded runner they can pass 5 s. */
const INTEGRATION_SPECS = [
  'src/__tests__/hooks-targets.smoke.spec.ts',
  'src/__tests__/project-root-isolation.spec.ts',
];

export default defineConfig(() =>
  packageTestConfig({ name: 'compiler', root: __dirname, integrationSpecs: INTEGRATION_SPECS })
);
