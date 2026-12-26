import { configDefaults, type TestProjectInlineConfiguration } from 'vitest/config';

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
