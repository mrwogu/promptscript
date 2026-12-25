import { isMap, isNode, isScalar, parseDocument, type YAMLMap } from 'yaml';
import type { Value } from '@promptscript/core';
import type { ValidationRule } from '../types.js';
import { skillObjects, textOf } from './skill-fields.js';

const FIELDS = [
  ['userInvocable', 'user-invocable'],
  ['disableModelInvocation', 'disable-model-invocation'],
] as const;

/** A parameter without a value can still get a boolean from the file which uses the skill. */
const HAS_PLACEHOLDER = /\{\{/;

function describeValue(value: Value | undefined): string {
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'object' && value !== null) return 'an object';
  return JSON.stringify(value);
}

/** The text of a field in a frontmatter which is one `{ }` mapping. */
function flowText(fields: YAMLMap, raw: string, key: string): string | undefined {
  const field = fields.items.find((item) => isScalar(item.key) && item.key.value === key);
  if (!field) return undefined;
  const range = isNode(field.value) ? field.value.range : undefined;
  return range ? raw.slice(range[0], range[1]).trim() : '';
}

/** The text of a field in a frontmatter with a line for each field. */
function lineText(raw: string, key: string): string | undefined {
  for (const line of raw.split('\n')) {
    const found = /^["']?([\w-]+)["']?\s*:/.exec(line);
    if (found?.[1] === key) return line.slice(found[0].length).split(' #')[0]!.trim();
  }
  return undefined;
}

/** The value of a field in the frontmatter of a SKILL.md, if it has the field. */
function frontmatterText(raw: unknown, key: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const fields = parseDocument(raw, { logLevel: 'silent' }).contents;
  return isMap(fields) && fields.flow ? flowText(fields, raw, key) : lineText(raw, key);
}

/** What is wrong with a value of a SKILL.md. */
function invalidText(
  raw: unknown,
  key: string,
  needsValue: boolean
): { name: string; problem: string } | undefined {
  const text = frontmatterText(raw, key);
  if (text === undefined || HAS_PLACEHOLDER.test(text) || /^(?:true|false)$/i.test(text)) {
    return undefined;
  }
  const isEmpty = /^(?:null|~)?$/i.test(text);
  if (isEmpty && !needsValue) return undefined;
  const value = isEmpty ? 'no value' : text;
  const problem = `${value} for "${key}" in its SKILL.md, which is not true or false, so targets can ignore the setting.`;
  return { name: key, problem };
}

/** What is wrong with a setting. The value of a `.prs` file wins over the one of SKILL.md. */
function invalidSetting(
  skill: Record<string, unknown>,
  field: string,
  key: string
): { name: string; problem: string } | undefined {
  const value = textOf(skill[field] as Value | undefined);
  if (value === undefined || value === null) {
    return invalidText(skill['__rawFrontmatter'], key, false);
  }
  if (typeof value === 'boolean') return undefined;
  if (typeof value === 'string' && HAS_PLACEHOLDER.test(value)) return undefined;
  const problem = `${describeValue(value)} for "${field}", which is not true or false, so the setting is ignored.`;
  return { name: field, problem };
}

/**
 * PS050: the settings of a skill which say who can start it must be booleans.
 *
 * Targets write only a boolean of a `.prs` file, so another value would be dropped. The frontmatter
 * of a SKILL.md is written as it is. `enabled` exists only there.
 */
export const validSkillInvocation: ValidationRule = {
  id: 'PS050',
  name: 'valid-skill-invocation',
  description: 'userInvocable, disableModelInvocation and enabled of a skill must be true or false',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    for (const { skillName, skill, loc } of skillObjects(ctx.ast)) {
      const settings = FIELDS.map(([field, key]) => invalidSetting(skill, field, key));
      settings.push(invalidText(skill['__rawFrontmatter'], 'enabled', true));
      for (const invalid of settings) {
        if (!invalid) continue;
        ctx.report({
          message: `Skill "${skillName}" has ${invalid.problem}`,
          location: loc,
          suggestion: `Write "${invalid.name}: true" or "${invalid.name}: false" without quotes.`,
        });
      }
    }
  },
};
