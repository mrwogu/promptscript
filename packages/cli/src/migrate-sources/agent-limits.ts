import { getAgentFieldStatus, listNativeAgentTargets } from '@promptscript/core';

/** Targets which write an agent, but not this limit of it. */
function targetsWithout(field: 'tools' | 'disallowedTools'): string[] {
  return listNativeAgentTargets().filter(
    (target) => getAgentFieldStatus(target, field) === 'not-supported'
  );
}

/** The others leave an empty list out, and then the agent gets every tool. */
const KEEPS_EMPTY_LIST = 'github';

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
      ...(hasValue(tools) ? targetsWithout('tools') : []),
      ...(isEmptyList(tools)
        ? listNativeAgentTargets().filter((target) => target !== KEEPS_EMPTY_LIST)
        : []),
      ...(isDenying ? targetsWithout('disallowedTools') : []),
    ]),
  ];
}
