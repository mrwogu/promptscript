import type { Program } from '@promptscript/core';
import { isSafeFileName, isSkillIncluded } from './base-formatter.js';
import { skillEntries, writesSkillFiles } from './skill-contract-warnings.js';
import type { FormatOptions, FormatterOutput, FormatterWarning } from './types.js';

/**
 * Warn when a skill has a name that is not safe for a file path. No target
 * writes a skill file for it.
 *
 * Targets that emit no skill files at all are reported through the resource
 * warnings, so they are skipped here.
 *
 * @internal
 */
export function getSkillNameWarnings(
  ast: Program,
  target: string,
  options: FormatOptions | undefined
): FormatterWarning[] {
  if (!writesSkillFiles(target, options)) return [];

  const skills = skillEntries(ast);
  if (!skills) return [];

  return Object.entries(skills.entries).flatMap(([name, skill]) => {
    if (typeof skill !== 'object' || skill === null || Array.isArray(skill)) return [];
    if (isSafeFileName(name) || !isSkillIncluded(name, options)) return [];
    return [
      {
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message: `Target "${target}" does not write skill ${JSON.stringify(name)}, because its name is not safe for a file path.`,
        suggestion: String.raw`Rename the skill. Use letters, digits and hyphens, without "/", "\" or "..".`,
        location: skills.location,
      },
    ];
  });
}

/** @internal */
export function appendSkillNameWarnings(
  output: FormatterOutput,
  ast: Program,
  target: string,
  options: FormatOptions | undefined
): FormatterOutput {
  const warnings = getSkillNameWarnings(ast, target, options);
  if (warnings.length === 0) return output;
  return {
    ...output,
    warnings: [...(output.warnings ?? []), ...warnings],
  };
}
