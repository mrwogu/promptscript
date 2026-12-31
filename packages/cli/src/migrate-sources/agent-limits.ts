import { getAgentFieldStatus, listNativeAgentTargets } from '@promptscript/core';

/** Targets whose agent files have no place for a list of tools. */
const WITHOUT_TOOLS = ['opencode', 'amp', 'augment'];
/** Targets which leave out an empty list, and then the agent gets every tool. */
const WITHOUT_EMPTY_LIST = ['claude', 'grok', 'factory'];
/** Targets which write an agent without the tools that it must not use. */
const WITHOUT_DISALLOWED = listNativeAgentTargets().filter(
  (target) => getAgentFieldStatus(target, 'disallowedTools') === 'not-supported'
);

export interface AgentLimits {
  tools?: unknown;
  disallowedTools?: unknown;
}

function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

function isEmptyList(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

/** The targets in which an agent with these fields could use more tools than its author allows. */
export function targetsWithoutLimits({ tools, disallowedTools }: AgentLimits): string[] {
  // An empty `tools` forbids every tool, and an empty `disallowedTools` forbids none
  const isDenying = hasValue(disallowedTools) && !isEmptyList(disallowedTools);
  return [
    ...new Set([
      ...(hasValue(tools) ? WITHOUT_TOOLS : []),
      ...(isEmptyList(tools) ? WITHOUT_EMPTY_LIST : []),
      ...(isDenying ? WITHOUT_DISALLOWED : []),
    ]),
  ];
}
