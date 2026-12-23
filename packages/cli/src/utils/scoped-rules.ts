import { relative } from 'node:path';
import {
  getTargetDefinition,
  TARGET_CAPABILITIES,
  type KnownTarget,
  type TargetEntry,
} from '@promptscript/core';
import type { ScoredSection } from '@promptscript/importer';
import type { ParsedTarget } from './target-config.js';

/** A `@guards` entry that an import made, and the file it came from. */
export interface ScopedRule {
  name: string;
  file: string;
}

/** These targets write scoped rules only with a multifile version. */
const NEEDS_MULTIFILE: ReadonlySet<string> = new Set(['cursor', 'grok']);

/** These targets write scoped rules, but not with `version: simple`. */
const NOT_IN_SIMPLE: ReadonlySet<string> = new Set(['claude', 'github', 'factory']);

export function writesScopedRules({ name, config }: ParsedTarget): boolean {
  const version = config?.version;
  if (NEEDS_MULTIFILE.has(name)) return version === 'multifile' || version === 'full';
  if (version === 'simple' && NOT_IN_SIMPLE.has(name)) return false;
  // Factory writes them as skills, so it does not list path-specific rules
  if (name === 'factory') return true;
  if (!Object.hasOwn(TARGET_CAPABILITIES, name)) return false;
  const { featureSupport } = getTargetDefinition(name as KnownTarget);
  return featureSupport['path-specific-rules'] === 'supported';
}

/**
 * Target entries for a new config, so that imported scoped rules are written. Grok with a
 * multifile version also writes CLAUDE.md and .claude/rules/, so that stays a choice of the user.
 */
export function withRuleVersions(targets: readonly string[]): TargetEntry[] {
  return targets.map((name) => (name === 'cursor' ? { [name]: { version: 'multifile' } } : name));
}

/** The scoped rules of the sections of one file. */
export function scopedRulesOf(sections: readonly ScoredSection[], file: string): ScopedRule[] {
  return sections
    .filter((section) => section.targetBlock === 'guards')
    .map((section) => ({ name: String(section.metadata?.['entryName'] ?? section.heading), file }));
}

/** A rule that a target does not write must not be lost without a word. */
export function scopedRuleWarning(
  rules: readonly ScopedRule[],
  cwd: string,
  targets: readonly ParsedTarget[] = []
): string[] {
  if (rules.length === 0) return [];
  const names = rules.map((rule) => `"${rule.name}" (${relative(cwd, rule.file)})`).join(', ');
  let warning =
    `Scoped rules (@guards) were imported: ${names}. Targets without path-specific rules ` +
    'do not write them, so do not delete the source files.';
  const without = targets.filter((target) => !writesScopedRules(target)).map((t) => t.name);
  if (without.length > 0) {
    warning += ` Configured targets that do not write them: ${without.join(', ')}.`;
    for (const name of without.filter((target) => NEEDS_MULTIFILE.has(target))) {
      const also = name === 'grok' ? ', which also writes CLAUDE.md and .claude/rules/' : '';
      warning += ` ${name} writes them with version: multifile${also}.`;
    }
  }
  return [warning];
}
