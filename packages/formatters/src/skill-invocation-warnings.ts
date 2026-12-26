import type { Block, Program, Value } from '@promptscript/core';
import { parse as parseYaml } from 'yaml';
import type { FormatOptions, FormatterOutput, FormatterWarning } from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsedFrontmatter(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = parseYaml(raw, { logLevel: 'silent' });
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Whether the skill file has `user-invocable: false`. The file of a `SKILL.md` keeps its own. */
function isHiddenFromUser(skill: Record<string, Value>): boolean {
  const raw = skill['__rawFrontmatter'];
  const value =
    typeof raw === 'string' ? parsedFrontmatter(raw)['user-invocable'] : skill['userInvocable'];
  return value === false;
}

function emittedSkills(
  block: Block,
  options: FormatOptions | undefined
): [string, Record<string, Value>][] {
  if (block.content.type !== 'ObjectContent' && block.content.type !== 'MixedContent') return [];
  const included = options?.targetConfig?.includeSkills ?? true;
  return Object.entries(block.content.properties).flatMap(([name, value]) => {
    const isIncluded = Array.isArray(included) ? included.includes(name) : included;
    return isIncluded && isRecord(value) ? [[name, value as Record<string, Value>]] : [];
  });
}

/**
 * Warn about the skills with `userInvocable: false` in the skill files of Grok Build, which hides
 * them from the model too.
 *
 * @internal
 */
export function appendSkillInvocationWarnings(
  output: FormatterOutput,
  ast: Program,
  options: FormatOptions | undefined
): FormatterOutput {
  const warnings: FormatterWarning[] = ast.blocks
    .filter(({ name }) => name === 'skills')
    .flatMap((block) => {
      const hidden = emittedSkills(block, options)
        .filter(([, skill]) => isHiddenFromUser(skill))
        .map(([name]) => `"${name}"`);
      if (hidden.length === 0) return [];
      return [
        {
          code: 'PS4002',
          ruleName: 'target-compatibility',
          message: `Target "grok" hides a skill with "userInvocable: false" from the user and from the model, so nothing can use: ${hidden.join(', ')}.`,
          suggestion:
            'Remove "userInvocable" to use the skill in Grok Build, or leave the skill out with "includeSkills" of the target.',
          location: block.loc,
        },
      ];
    });
  if (warnings.length === 0) return output;
  return { ...output, warnings: [...(output.warnings ?? []), ...warnings] };
}
