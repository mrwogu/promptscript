import { toNativeAgentName } from './agent-names.js';
import type { TargetConfig } from './types/config.js';

/** Whether the `includeSkills` filter of a target allows the skill. */
export function isSkillIncluded(
  name: string,
  config?: Pick<TargetConfig, 'includeSkills'>
): boolean {
  const includeSkills = config?.includeSkills;
  if (includeSkills === false) return false;
  return !Array.isArray(includeSkills) || includeSkills.includes(name);
}

/**
 * Whether `includeAgents` and `excludeAgents` of a target allow the agent. The name can be the
 * source name (`team.reviewer`) or the native file name (`team-reviewer`).
 */
export function isAgentIncluded(
  name: string,
  config?: Pick<TargetConfig, 'includeAgents' | 'excludeAgents'>
): boolean {
  const names = new Set([name, toNativeAgentName(name)]);
  const matches = (list: readonly string[]): boolean => list.some((entry) => names.has(entry));

  const { includeAgents, excludeAgents } = config ?? {};
  if (includeAgents === false) return false;
  if (Array.isArray(includeAgents) && !matches(includeAgents)) return false;
  return !Array.isArray(excludeAgents) || !matches(excludeAgents);
}
