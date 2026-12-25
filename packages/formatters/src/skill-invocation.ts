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
export const SHARED_SKILL_DIRECTORY = '.agents/skills/';

/** Where Codex reads the settings of a skill, in the directory of the skill. */
export const CODEX_SKILL_CONFIG_PATH = 'agents/openai.yaml';

/**
 * Whether a file with the settings for Codex keeps the model from using the skill.
 *
 * @internal Shared with the CLI.
 */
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

/** Whether the frontmatter of a `SKILL.md` has a field. */
export function hasSkillField(rawFrontmatter: string | undefined, field: string): boolean {
  return rawFrontmatter !== undefined && field in parsedYaml(rawFrontmatter);
}

/** Who can start a skill in Windsurf by the `triggers` which its `SKILL.md` has itself. */
export function ownSkillTriggers(rawFrontmatter: string | undefined): string[] | undefined {
  if (rawFrontmatter === undefined) return undefined;
  const triggers = parsedYaml(rawFrontmatter)['triggers'];
  if (typeof triggers === 'string') return triggers.split(/[\s,]+/);
  return Array.isArray(triggers) ? triggers.map(String) : undefined;
}

/** Whether the skills of a target are configured to be in the directory which targets share. */
export function isSharedSkillDirectory(directory: string | undefined): boolean {
  const segments = (directory ?? '').split('/').filter((part) => part !== '' && part !== '.');
  return `${segments.join('/')}/`.startsWith(SHARED_SKILL_DIRECTORY);
}

/**
 * Who can start a skill. The frontmatter of a `SKILL.md` has the values of the `.prs` files too,
 * so only that one counts.
 */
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
  if (hasSkillField(source.rawFrontmatter, 'user-invocable')) return [];
  if (hidden.isHiddenFromUser) return ['user-invocable: false'];
  const isCommand = source.userInvocable === true || hidden.isHiddenFromModel;
  return isCommand ? ['user-invocable: true'] : [];
}

/** Devin reads the skills of Windsurf. A list without the user or the model keeps that one out. */
function triggerLines(source: SkillInvocationSource, hidden: SkillInvocation): string[] {
  if (hasSkillField(source.rawFrontmatter, 'triggers')) return [];
  if (hidden.isHiddenFromModel) return ['triggers: [user]'];
  return hidden.isHiddenFromUser ? ['triggers: [model]'] : [];
}

/**
 * The frontmatter lines which say who can start a skill, for a target without a skill file of its
 * own format. The frontmatter of a `SKILL.md` has the common lines already.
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
  if (source.rawFrontmatter !== undefined) {
    return target === 'crush' ? crushLines(source, hidden) : [];
  }
  if (target === 'gitlab-duo') return [];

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
