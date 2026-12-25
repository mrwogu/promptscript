import {
  isKnownTarget,
  isPromptTarget,
  resolveTargetVersion,
  TARGET_CAPABILITIES,
  type Block,
  type Program,
  type Value,
} from '@promptscript/core';
import {
  CODEX_SKILL_CONFIG_PATH,
  hasCodexUserPolicy,
  skillInvocation,
  supportsSkillInvocation,
  type SkillInvocation,
} from './skill-invocation.js';
import type { FormatOptions, FormatterOutput, FormatterWarning } from './types.js';

interface EmittedSkill {
  readonly name: string;
  readonly fields: Readonly<Record<string, Value>>;
  readonly hidden: SkillInvocation;
}

interface InvocationLoss {
  readonly isLost: (skill: EmittedSkill) => boolean;
  readonly message: string;
  readonly suggestion: string;
}

function emittedSkills(block: Block, options: FormatOptions | undefined): EmittedSkill[] {
  if (block.content.type !== 'ObjectContent' && block.content.type !== 'MixedContent') return [];
  const included = options?.targetConfig?.includeSkills ?? true;
  return Object.entries(block.content.properties).flatMap(([name, value]) => {
    const isIncluded = Array.isArray(included) ? included.includes(name) : included;
    if (!isIncluded || !value || typeof value !== 'object' || Array.isArray(value)) return [];
    const fields = value as Record<string, Value>;
    const raw = fields['__rawFrontmatter'];
    const hidden = skillInvocation({
      rawFrontmatter: typeof raw === 'string' ? raw : undefined,
      disableModelInvocation: fields['disableModelInvocation'],
      userInvocable: fields['userInvocable'],
    });
    return [{ name, fields, hidden }];
  });
}

/** Whether a skill brings a file with settings for Codex which leaves the skill to the model. */
function hasOtherCodexPolicy({ fields }: EmittedSkill): boolean {
  const resources = Array.isArray(fields['resources']) ? fields['resources'] : [];
  return resources.some((resource) => {
    const { relativePath, content } = resource as Record<string, Value>;
    return (
      relativePath === CODEX_SKILL_CONFIG_PATH &&
      typeof content === 'string' &&
      !hasCodexUserPolicy(content)
    );
  });
}

const LEAVE_OUT = 'leave the skill out with "includeSkills" of the target';

/** What a target does not do with the settings of a skill. */
function invocationLosses(target: string): InvocationLoss[] {
  const losses: InvocationLoss[] = [];
  if (!supportsSkillInvocation(target, 'disableModelInvocation')) {
    losses.push({
      isLost: ({ hidden }) => hidden.isHiddenFromModel,
      message: `Target "${target}" has no documented field for "disableModelInvocation: true", so the model can use`,
      suggestion: `Say in the skill when to use it, or ${LEAVE_OUT}.`,
    });
  } else if (target === 'codex') {
    losses.push({
      isLost: (skill) => skill.hidden.isHiddenFromModel && hasOtherCodexPolicy(skill),
      message: `The skill has its own "${CODEX_SKILL_CONFIG_PATH}", which target "codex" reads instead of "disableModelInvocation: true", so the model can use`,
      suggestion: `Set "allow_implicit_invocation: false" below "policy" in that file.`,
    });
  }
  if (target === 'grok') {
    losses.push({
      isLost: ({ hidden }) => hidden.isHiddenFromUser,
      message:
        'Target "grok" hides a skill with "userInvocable: false" from the user and from the model, so nothing can use',
      suggestion: `Remove "userInvocable" to use the skill in Grok Build, or ${LEAVE_OUT}.`,
    });
  } else if (target === 'windsurf') {
    losses.push({
      isLost: ({ hidden }) => hidden.isHiddenFromUser && hidden.isHiddenFromModel,
      message:
        'Target "windsurf" has no documented way to hide a skill from the user and from the model, so the user can start',
      suggestion: `Remove one of the two settings, or ${LEAVE_OUT}.`,
    });
  } else if (!supportsSkillInvocation(target, 'userInvocable')) {
    losses.push({
      isLost: ({ hidden }) => hidden.isHiddenFromUser,
      message: `Target "${target}" has no documented field for "userInvocable: false", so the user can start`,
      suggestion: `Remove "userInvocable" if the user can start the skill, or ${LEAVE_OUT}.`,
    });
  }
  return losses;
}

/**
 * Warn about skills with `disableModelInvocation: true` or `userInvocable: false` when the target
 * has no field for it, or does something else with it. Each setting has one warning, which names
 * the skills.
 *
 * @internal
 */
export function getSkillInvocationWarnings(
  ast: Program,
  target: string,
  options?: FormatOptions
): FormatterWarning[] {
  if (!isKnownTarget(target) || isPromptTarget(target)) return [];
  const capability = TARGET_CAPABILITIES[target];
  const resource = capability.resources.find(({ kind }) => kind === 'skills');
  if (!resource?.versions.includes(resolveTargetVersion(capability, options?.version))) return [];

  const block = ast.blocks.find(({ name }) => name === 'skills');
  if (!block) return [];
  const skills = emittedSkills(block, options);
  return invocationLosses(target).flatMap(({ isLost, message, suggestion }) => {
    const names = skills.filter(isLost).map(({ name }) => `"${name}"`);
    if (names.length === 0) return [];
    return [
      {
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message: `${message}: ${names.join(', ')}.`,
        suggestion,
        location: block.loc,
      },
    ];
  });
}

/** @internal */
export function appendSkillInvocationWarnings(
  output: FormatterOutput,
  ast: Program,
  target: string,
  options: FormatOptions | undefined
): FormatterOutput {
  const warnings = getSkillInvocationWarnings(ast, target, options);
  if (warnings.length === 0) return output;
  return { ...output, warnings: [...(output.warnings ?? []), ...warnings] };
}
