import type { KnownTarget, Value } from '@promptscript/core';
import { parse as parseYaml } from 'yaml';

/** A setting of a skill which says who can start it. */
export type SkillInvocationField = 'disableModelInvocation' | 'userInvocable';

/** Who can start a skill. Both are false for a skill without the settings. */
export interface SkillInvocation {
  readonly isHiddenFromModel: boolean;
  readonly isHiddenFromUser: boolean;
}

/** What a skill file is written from. */
export interface SkillInvocationSource {
  readonly rawFrontmatter?: string;
  readonly disableModelInvocation?: Value;
  readonly userInvocable?: Value;
}

const BOTH: readonly SkillInvocationField[] = ['disableModelInvocation', 'userInvocable'];
const MODEL_ONLY: readonly SkillInvocationField[] = ['disableModelInvocation'];

/**
 * The settings which the documentation of a target has a field for. A target which writes skills
 * and is not here has none.
 */
const SUPPORTED_FIELDS: Partial<Record<KnownTarget, readonly SkillInvocationField[]>> = {
  claude: BOTH,
  codebuddy: BOTH,
  'command-code': BOTH,
  crush: BOTH,
  factory: BOTH,
  github: BOTH,
  grok: BOTH,
  'mistral-vibe': BOTH,
  openclaw: BOTH,
  pochi: BOTH,
  'qwen-code': BOTH,
  // `triggers` lists who can start a skill
  windsurf: BOTH,
  // The policy is in agents/openai.yaml
  codex: MODEL_ONLY,
  cursor: MODEL_ONLY,
  opencode: MODEL_ONLY,
  pi: MODEL_ONLY,
  // A skill is no slash command unless its metadata says so
  'gitlab-duo': ['userInvocable'],
};

/** Several targets read the skills of this directory, so each writes the same file. */
const SHARED_SKILL_DIRECTORY = '.agents/skills/';

/** Where Codex reads the settings of a skill, in the directory of the skill. */
export const CODEX_SKILL_CONFIG_PATH = 'agents/openai.yaml';

/** Whether a file with the settings for Codex keeps the model from using the skill. */
export function hasCodexUserPolicy(content: string): boolean {
  const policy = parsedYaml(content)['policy'];
  return isRecord(policy) && policy['allow_implicit_invocation'] === false;
}

export function supportsSkillInvocation(target: string, field: SkillInvocationField): boolean {
  return SUPPORTED_FIELDS[target as KnownTarget]?.includes(field) ?? false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsedYaml(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = parseYaml(text, { logLevel: 'silent' });
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Who can start a skill. The file of a `SKILL.md` keeps its own frontmatter, so that one counts. */
export function skillInvocation(source: SkillInvocationSource): SkillInvocation {
  if (source.rawFrontmatter === undefined) {
    return {
      isHiddenFromModel: source.disableModelInvocation === true,
      isHiddenFromUser: source.userInvocable === false,
    };
  }
  const frontmatter = parsedYaml(source.rawFrontmatter);
  return {
    isHiddenFromModel: frontmatter['disable-model-invocation'] === true,
    isHiddenFromUser: frontmatter['user-invocable'] === false,
  };
}

/** Crush makes a skill a command only when the field is true. */
function crushLines(source: SkillInvocationSource, hidden: SkillInvocation): string[] {
  if (hidden.isHiddenFromUser) return ['user-invocable: false'];
  const isCommand = source.userInvocable === true || hidden.isHiddenFromModel;
  return isCommand ? ['user-invocable: true'] : [];
}

/** Devin reads the skills of Windsurf. A list without the user or the model keeps that one out. */
function triggerLines(source: SkillInvocationSource, hidden: SkillInvocation): string[] {
  if (source.rawFrontmatter && 'triggers' in parsedYaml(source.rawFrontmatter)) return [];
  if (hidden.isHiddenFromModel) return ['triggers: [user]'];
  return hidden.isHiddenFromUser ? ['triggers: [model]'] : [];
}

/**
 * The frontmatter lines which say who can start a skill, for a target without a skill file of its
 * own format. The frontmatter of a `SKILL.md` has its own lines already.
 */
export function skillInvocationLines(
  target: string,
  skillPath: string,
  source: SkillInvocationSource
): string[] {
  const hidden = skillInvocation(source);
  if (skillPath.startsWith(SHARED_SKILL_DIRECTORY)) {
    const isWritten = hidden.isHiddenFromModel && source.rawFrontmatter === undefined;
    return isWritten ? ['disable-model-invocation: true'] : [];
  }
  if (target === 'windsurf') return triggerLines(source, hidden);
  if (target === 'gitlab-duo' || source.rawFrontmatter !== undefined) return [];

  const lines: string[] = [];
  if (hidden.isHiddenFromModel && supportsSkillInvocation(target, 'disableModelInvocation')) {
    lines.push('disable-model-invocation: true');
  }
  if (target === 'crush') return [...lines, ...crushLines(source, hidden)];
  if (hidden.isHiddenFromUser && supportsSkillInvocation(target, 'userInvocable')) {
    lines.push('user-invocable: false');
  }
  return lines;
}
