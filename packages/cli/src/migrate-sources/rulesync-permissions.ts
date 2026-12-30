import { isTable, tableOf, type Table } from './foreign-project.js';
import type { ToolPermissions } from './foreign-permissions.js';
import { canHaveSecret } from './mcp-secrets.js';

const TOOLS = new Map(
  Object.entries({
    bash: 'Bash',
    read: 'Read',
    edit: 'Edit',
    write: 'Write',
    webfetch: 'WebFetch',
    websearch: 'WebSearch',
    grep: 'Grep',
    glob: 'Glob',
    notebookedit: 'NotebookEdit',
    agent: 'Agent',
    skill: 'Skill',
  })
);
/** Claude Code checks the paths of these tools with the rules of another one. */
const PATH_RULES = new Map(
  Object.entries({
    write: 'Edit',
    notebookedit: 'Edit',
    glob: 'Read',
  })
);
const ACTIONS = ['allow', 'ask', 'deny'] as const;

function claudeRule(category: string, pattern: string): string {
  const tool = TOOLS.get(category) ?? category;
  if (pattern === '*') return tool;
  return `${PATH_RULES.get(category) ?? tool}(${pattern})`;
}

/** The shared permissions as settings of Claude Code, the one target which takes them. */
export function claudePermissions(json: Table, notes: string[]): ToolPermissions | undefined {
  const sections = Object.keys(json).filter((key) => key !== 'permission' && isTable(json[key]));
  if (sections.length > 0) {
    notes.push(`Permissions which only some tools have were not taken: ${sections.join(', ')}.`);
  }
  const result: ToolPermissions = {};
  for (const [category, patterns] of Object.entries(tableOf(json['permission']))) {
    // One action for a tool is the same as the pattern `*`
    const rules = isTable(patterns) ? patterns : { '*': patterns };
    for (const [pattern, action] of Object.entries(rules)) {
      // Without the wildcards, because `--token *` has no value
      if (canHaveSecret(pattern.replaceAll('*', ''))) {
        notes.push(
          `A permission of ${category} was not taken, because its pattern has a literal secret or a ` +
            'webhook address. Write the rule again without it.'
        );
        continue;
      }
      const known = ACTIONS.find((name) => name === action);
      if (known === undefined || category === '*') {
        notes.push(
          `The permission ${category} "${pattern}": ${JSON.stringify(action)} was not taken, ` +
            'check it by hand.'
        );
        continue;
      }
      result[known] = [...(result[known] ?? []), claudeRule(category, pattern)];
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}
