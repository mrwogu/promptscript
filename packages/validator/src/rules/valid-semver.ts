import type { ValidationRule } from '../types.js';

const SEMVER_CORE = String.raw`(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)`;
const SEMVER_PRERELEASE = String.raw`(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*`;
const SEMVER_BUILD = String.raw`[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*`;
const SEMVER_RE = new RegExp(
  String.raw`^${SEMVER_CORE}(?:-${SEMVER_PRERELEASE})?(?:\+${SEMVER_BUILD})?$`
);

/**
 * Check if a string is a valid semantic version (SemVer 2.0.0).
 * Validates MAJOR.MINOR.PATCH with optional prerelease and build metadata,
 * rejecting leading zeros in numeric core and prerelease identifiers.
 *
 * @internal
 */
export function isValidSemver(version: string): boolean {
  if (!version) {
    return false;
  }

  return SEMVER_RE.test(version);
}

/**
 * PS003: Syntax version must be valid semver
 */
export const validSemver: ValidationRule = {
  id: 'PS003',
  name: 'valid-semver',
  description: 'Syntax version must be valid semantic version',
  defaultSeverity: 'error',
  validate: (ctx) => {
    const meta = ctx.ast.meta;
    if (!meta?.fields?.['syntax']) {
      // PS002 will report the missing syntax
      return;
    }

    const syntax = meta.fields['syntax'];
    if (typeof syntax !== 'string') {
      ctx.report({
        message: '@meta.syntax must be a string',
        location: meta.loc ?? ctx.ast.loc,
        suggestion: 'Use a string value like syntax: "1.0.0"',
      });
      return;
    }

    if (!isValidSemver(syntax)) {
      ctx.report({
        message: `Invalid semantic version: "${syntax}"`,
        location: meta.loc ?? ctx.ast.loc,
        suggestion:
          'Use semantic versioning format: MAJOR.MINOR.PATCH (e.g., "1.0.0", "2.1.0-beta.1")',
      });
    }
  },
};
