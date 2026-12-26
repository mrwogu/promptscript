import {
  configDefaults,
  type TestProjectInlineConfiguration,
  type ViteUserConfig,
} from 'vitest/config';

const UNIT_INCLUDE = ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'];

/** A new spec named like this gets the longer timeout without being listed. */
const INTEGRATION_PATTERN = '{src,tests}/**/*.integration.spec.ts';

/** Long enough for a slow runner, short enough that a real hang still ends the job. */
const INTEGRATION_TIMEOUT_MS = 60_000;

/**
 * Splits the specs of a package into a unit project and an integration project, so that
 * only the slow specs get the longer timeout and the 5 s still shows a hanging unit spec.
 *
 * `include` sits in the unit project only: with `extends: true` the root `include` would be
 * merged into the list of the integration project and every spec would run twice.
 */
export function testProjects(
  name: string,
  integrationSpecs: readonly string[]
): TestProjectInlineConfiguration[] {
  const integration = [INTEGRATION_PATTERN, ...integrationSpecs];
  return [
    {
      extends: true,
      test: {
        name,
        include: UNIT_INCLUDE,
        exclude: [...configDefaults.exclude, ...integration],
      },
    },
    {
      extends: true,
      test: {
        name: `${name}-integration`,
        include: integration,
        testTimeout: INTEGRATION_TIMEOUT_MS,
        hookTimeout: INTEGRATION_TIMEOUT_MS,
      },
    },
  ];
}

export interface PackageTestOptions {
  /** Folder name of the package under `packages/`. */
  name: string;
  /** `__dirname` of the package config. */
  root: string;
  integrationSpecs: readonly string[];
}

/** The whole vitest config of a package which writes a coverage and a JUnit report. */
export function packageTestConfig({
  name,
  root,
  integrationSpecs,
}: PackageTestOptions): ViteUserConfig {
  return {
    resolve: {
      tsconfigPaths: true,
    },
    root,
    cacheDir: `../../node_modules/.vite/packages/${name}`,
    test: {
      name,
      watch: false,
      globals: true,
      environment: 'node',
      reporters: ['default', 'junit'],
      outputFile: {
        junit: `../../coverage/packages/${name}/test-report.junit.xml`,
      },
      coverage: {
        reportsDirectory: `../../coverage/packages/${name}`,
        provider: 'v8',
      },
      projects: testProjects(name, integrationSpecs),
    },
  };
}
