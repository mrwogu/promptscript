/** Targets whose agent files have no place for a list of tools. */
const WITHOUT_TOOLS = ['opencode', 'amp', 'augment'];
/** Targets which leave out an empty list, and then the agent gets every tool. */
const WITHOUT_EMPTY_LIST = ['claude', 'grok', 'factory', 'github'];

export interface AgentLimits {
  tools?: unknown;
  disallowedTools?: unknown;
}

function hasLimit(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

/** The targets in which an agent with these fields could use more tools than its author allows. */
export function targetsWithoutLimits({ tools, disallowedTools }: AgentLimits): string[] {
  const isEmpty = Array.isArray(tools) && tools.length === 0;
  return [
    ...(hasLimit(tools) || hasLimit(disallowedTools) ? WITHOUT_TOOLS : []),
    ...(isEmpty ? WITHOUT_EMPTY_LIST : []),
  ];
}
