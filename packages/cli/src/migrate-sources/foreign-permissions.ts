import { stringify as stringifyYaml } from 'yaml';
import type { TargetEntry } from '@promptscript/core';
import { stripControlCharacters } from '../commands/release/git.js';
import { parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import { tableOf } from './foreign-project.js';

const ACTIONS = ['allow', 'ask', 'deny'] as const;

/** What the agent may do, as rules of Claude Code. */
export type ToolPermissions = Partial<Record<(typeof ACTIONS)[number], string[]>>;

/** The rules which the settings of a target do not have yet. */
function missingRules(permissions: ToolPermissions, { config }: ParsedTarget): ToolPermissions {
  const own = tableOf(tableOf(tableOf(config)['settings'])['permissions']);
  const missing = ACTIONS.map((action) => {
    const known = own[action];
    const rules = permissions[action] ?? [];
    return [action, rules.filter((rule) => !Array.isArray(known) || !known.includes(rule))];
  });
  return Object.fromEntries(missing.filter(([, rules]) => rules!.length > 0)) as ToolPermissions;
}

function configLines(permissions: ToolPermissions): string {
  const lines = stringifyYaml([{ claude: { settings: { permissions } } }], { lineWidth: 0 });
  return lines.trimEnd().replaceAll(/^/gm, '  ');
}

/** The targets of a new config, where Claude Code gets the permissions of the other tool. */
export function withPermissions(
  targets: TargetEntry[],
  permissions: ToolPermissions | undefined
): TargetEntry[] {
  if (!permissions) return targets;
  return parseTargetEntries(targets).map(({ name, config }) =>
    name === 'claude'
      ? { claude: { ...config, settings: { ...tableOf(config?.settings), permissions } } }
      : entryOf(name, config)
  );
}

function entryOf(name: string, config: ParsedTarget['config']): TargetEntry {
  return config ? { [name]: config } : name;
}

/**
 * What the user has to know about the permissions, for the targets which the config has at the
 * end. A deny rule which nobody enforces is dangerous, so the missing rules are named as a whole.
 */
export function permissionWarnings(
  toolName: string,
  permissions: ToolPermissions | undefined,
  targets: ParsedTarget[]
): string[] {
  if (!permissions) return [];
  const warnings: string[] = [];
  const claude = targets.filter(({ name }) => name === 'claude');
  const others = targets.filter(({ name }) => name !== 'claude').map(({ name }) => name);
  if (others.length > 0) {
    warnings.push(
      'PromptScript writes permissions only for Claude Code. These targets get no allow, ask or ' +
        `deny rules, so set them in the tool itself: ${[...new Set(others)].join(', ')}.`
    );
  }
  const missing =
    claude.length > 0 ? claude.map((t) => missingRules(permissions, t)) : [permissions];
  const texts = missing.filter((rules) => Object.keys(rules).length > 0).map(configLines);
  for (const text of new Set(texts)) {
    warnings.push(
      `These permissions of ${toolName} are not in promptscript.yaml, so nothing enforces them. ` +
        `For Claude Code add them to its target:\n${text}`
    );
  }
  if (texts.length === 0 && permissions.allow) {
    warnings.push(
      `Claude Code will do this without asking, as in ${toolName}: ${stripControlCharacters(permissions.allow.join(', '))}. ` +
        'Check settings.permissions of the claude target in promptscript.yaml.'
    );
  }
  return warnings;
}
