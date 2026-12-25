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
  hasSkillField,
  isSharedSkillDirectory,
  ownSkillTriggers,
  SHARED_SKILL_DIRECTORY,
  skillInvocation,
  supportsSkillInvocation,
  type SkillInvocation,
} from './skill-invocation.js';
import type { FormatOptions, FormatterOutput, FormatterWarning } from './types.js';

interface EmittedSkill {
  readonly name: string;
  readonly fields: Readonly<Record<string, Value>>;
  readonly hidden: SkillInvocation;
  readonly rawFrontmatter: string | undefined;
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
    const rawFrontmatter = typeof raw === 'string' ? raw : undefined;
    const hidden = skillInvocation({
      rawFrontmatter,
      disableModelInvocation: fields['disableModelInvocation'],
      userInvocable: fields['userInvocable'],
    });
    return [{ name, fields, hidden, rawFrontmatter }];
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

const MODEL_CAN = 'so the model can use';
const USER_CAN = 'so the user can start';
const NOTHING_CAN = 'so nothing can use';
const LEAVE_SHARED = `Remove "skillBaseDir" of the target, or ${LEAVE_OUT}.`;

/** Targets which write a skill file of their own format, also in the shared directory. */
const OWN_FORMAT: ReadonlySet<string> = new Set(['claude', 'factory', 'github', 'grok']);
/** Targets where a skill without `user-invocable` is not for the user. */
const HIDDEN_BY_DEFAULT: ReadonlySet<string> = new Set(['crush', 'gitlab-duo']);

/** A setting which the skill files in the directory that targets share do not have. */
function sharedLoss(
  target: string,
  setting: string,
  field: string,
  effect: string,
  isLost: InvocationLoss['isLost']
): InvocationLoss {
  const directory = SHARED_SKILL_DIRECTORY.slice(0, -1);
  return {
    isLost,
    message: `Target "${target}" needs "${field}" for "${setting}", which the skill files in "${directory}" do not get, ${effect}`,
    suggestion: LEAVE_SHARED,
  };
}

const DISABLED_MODEL = 'disableModelInvocation: true';
const HIDDEN_USER = 'userInvocable: false';

/** What Windsurf does not do, which reads `triggers` and not the common fields. */
function windsurfLosses(isShared: boolean): InvocationLoss[] {
  const ownLoss = (
    setting: string,
    party: string,
    other: string,
    effect: string,
    isHidden: (hidden: SkillInvocation) => boolean
  ): InvocationLoss => ({
    isLost: ({ hidden, rawFrontmatter }) =>
      isHidden(hidden) && ownSkillTriggers(rawFrontmatter)?.includes(party) === true,
    message: `The SKILL.md has its own "triggers", which target "windsurf" reads instead of "${setting}", ${effect}`,
    suggestion: `Remove "triggers" from the SKILL.md, or write "triggers: [${other}]" in it.`,
  });
  const own = [
    ownLoss(DISABLED_MODEL, 'model', 'user', MODEL_CAN, (hidden) => hidden.isHiddenFromModel),
    ownLoss(HIDDEN_USER, 'user', 'model', USER_CAN, (hidden) => hidden.isHiddenFromUser),
  ];
  const hasNoTriggers = ({ rawFrontmatter }: EmittedSkill): boolean =>
    !hasSkillField(rawFrontmatter, 'triggers');
  if (isShared) {
    return [
      ...own,
      sharedLoss(
        'windsurf',
        DISABLED_MODEL,
        'triggers',
        MODEL_CAN,
        (skill) => skill.hidden.isHiddenFromModel && hasNoTriggers(skill)
      ),
      sharedLoss(
        'windsurf',
        HIDDEN_USER,
        'triggers',
        USER_CAN,
        (skill) => skill.hidden.isHiddenFromUser && hasNoTriggers(skill)
      ),
    ];
  }
  return [
    ...own,
    {
      isLost: (skill) =>
        skill.hidden.isHiddenFromUser && skill.hidden.isHiddenFromModel && hasNoTriggers(skill),
      message: `Target "windsurf" has no documented way to hide a skill from the user and from the model, ${USER_CAN}`,
      suggestion: `Remove one of the two settings, or ${LEAVE_OUT}.`,
    },
  ];
}

/** What a target does not do with `disableModelInvocation: true`. */
function modelLosses(target: string, isShared: boolean): InvocationLoss[] {
  if (!supportsSkillInvocation(target, 'disableModelInvocation')) {
    return [
      {
        isLost: ({ hidden }) => hidden.isHiddenFromModel,
        message: `Target "${target}" has no documented field for "${DISABLED_MODEL}", ${MODEL_CAN}`,
        suggestion: `Say in the skill when to use it, or ${LEAVE_OUT}.`,
      },
    ];
  }
  if (target === 'codex') {
    return [
      {
        isLost: (skill) => skill.hidden.isHiddenFromModel && hasOtherCodexPolicy(skill),
        message: `The skill has its own "${CODEX_SKILL_CONFIG_PATH}", which target "codex" reads instead of "${DISABLED_MODEL}", ${MODEL_CAN}`,
        suggestion: `Set "allow_implicit_invocation: false" below "policy" in that file.`,
      },
    ];
  }
  if (target !== 'crush' || !isShared) return [];
  return [
    sharedLoss(
      target,
      DISABLED_MODEL,
      'user-invocable: true',
      NOTHING_CAN,
      ({ hidden, rawFrontmatter }) =>
        hidden.isHiddenFromModel &&
        !hidden.isHiddenFromUser &&
        !hasSkillField(rawFrontmatter, 'user-invocable')
    ),
  ];
}

/** What a target does not do with `userInvocable: false`. */
function userLosses(target: string, isShared: boolean): InvocationLoss[] {
  if (target === 'grok') {
    return [
      {
        isLost: ({ hidden }) => hidden.isHiddenFromUser,
        message: `Target "grok" hides a skill with "${HIDDEN_USER}" from the user and from the model, ${NOTHING_CAN}`,
        suggestion: `Remove "userInvocable" to use the skill in Grok Build, or ${LEAVE_OUT}.`,
      },
    ];
  }
  if (!supportsSkillInvocation(target, 'userInvocable')) {
    return [
      {
        isLost: ({ hidden }) => hidden.isHiddenFromUser,
        message: `Target "${target}" has no documented field for "${HIDDEN_USER}", ${USER_CAN}`,
        suggestion: `Remove "userInvocable" if the user can start the skill, or ${LEAVE_OUT}.`,
      },
    ];
  }
  if (!isShared || OWN_FORMAT.has(target) || HIDDEN_BY_DEFAULT.has(target)) return [];
  return [
    sharedLoss(
      target,
      HIDDEN_USER,
      'user-invocable: false',
      USER_CAN,
      ({ hidden, rawFrontmatter }) => hidden.isHiddenFromUser && rawFrontmatter === undefined
    ),
  ];
}

/** What a target does not do with the settings of a skill. */
function invocationLosses(target: string, isShared: boolean): InvocationLoss[] {
  if (target === 'windsurf') return windsurfLosses(isShared);
  return [...modelLosses(target, isShared), ...userLosses(target, isShared)];
}

/**
 * Warn about skills with `disableModelInvocation: true` or `userInvocable: false` when the target
 * has no field for it, does something else with it, or cannot get it in a shared directory. Each setting has one warning, which names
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
  const isShared = isSharedSkillDirectory(options?.targetConfig?.skillBaseDir);
  return invocationLosses(target, isShared).flatMap(({ isLost, message, suggestion }) => {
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
