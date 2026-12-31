import { isTable, tableOf, type Table } from './foreign-project.js';
import type { ToolPermissions } from './foreign-permissions.js';
import { canHaveSecret } from './mcp-secrets.js';
import { targetOf } from './rulesync-tools.js';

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

/** From the strictest one. An action which nobody knows is no allow. */
const STRICTNESS = ['deny', 'ask', undefined, 'allow'];

function strictest(first: unknown, second: unknown): unknown {
  const rank = (action: unknown): number =>
    STRICTNESS.indexOf(ACTIONS.find((name) => name === action));
  return rank(first) <= rank(second) ? first : second;
}

/** One action for a tool is the same as the pattern `*`. */
function patternsOf(value: unknown): Table {
  if (value === undefined) return {};
  return isTable(value) ? value : { '*': value };
}

/** A copy which also keeps a rule with the name `__proto__`. */
function copyOfRules(rules: Table): Table {
  return Object.assign(Object.create(null) as Table, rules);
}

/**
 * The rules of a category which a tool has for itself. They replace the shared ones in rulesync, so
 * no shared `allow` stays, but what the shared ones forbid stays forbidden.
 */
function ownRules(shared: Table, own: Table): Table {
  const result = copyOfRules(own);
  for (const [pattern, action] of Object.entries(shared)) {
    if (Object.hasOwn(own, pattern)) result[pattern] = strictest(own[pattern], action);
    else if (action !== 'allow') result[pattern] = action;
  }
  return result;
}

/** The shared rules with those of the Claude Code sections. */
function rulesForClaude(json: Table, notes: string[]): Table {
  const rules = copyOfRules(tableOf(json['permission']));
  for (const tool of Object.keys(json).filter((name) => targetOf(name) === 'claude')) {
    const own = Object.entries(tableOf(tableOf(json[tool])['permission']));
    for (const [category, value] of own) {
      rules[category] = ownRules(patternsOf(rules[category]), patternsOf(value));
    }
    if (own.length > 0) {
      notes.push(
        `${tool} has its own permissions. Where they and the shared ones differ, the stricter rule ` +
          'was taken.'
      );
    }
  }
  return rules;
}

/** What has no place: the sections of other tools, and other settings of Claude Code. */
function noteSections(json: Table, notes: string[]): void {
  const sections = Object.keys(json).filter((key) => key !== 'permission' && isTable(json[key]));
  const others = sections.filter((name) => targetOf(name) !== 'claude');
  if (others.length > 0) {
    notes.push(`Permissions which only some tools have were not taken: ${others.join(', ')}.`);
  }
  const settings = sections
    .filter((name) => !others.includes(name))
    .flatMap((name) => Object.keys(tableOf(json[name])).map((key) => `${name}.${key}`))
    .filter((key) => !key.endsWith('.permission'));
  if (settings.length > 0) {
    notes.push(`These settings of the permissions were not taken: ${settings.join(', ')}.`);
  }
}

function isEverything(category: string, pattern: string): boolean {
  return category === '*' && pattern === '*';
}

/** The permissions as settings of Claude Code, the one target which takes them. */
export function claudePermissions(json: Table, notes: string[]): ToolPermissions | undefined {
  noteSections(json, notes);
  const result: ToolPermissions = {};
  /** Categories with a rule against something which was not taken */
  const open = new Set<string>();
  const allowed: [category: string, rule: string][] = [];
  for (const [category, patterns] of Object.entries(rulesForClaude(json, notes))) {
    for (const [pattern, action] of Object.entries(patternsOf(patterns))) {
      const known = ACTIONS.find((name) => name === action);
      const problem = ruleProblem(category, pattern, action);
      if (problem) {
        notes.push(problem);
        // Without `*` as the category and the pattern Claude Code asks, so that is not wider
        if (known !== 'allow' && !isEverything(category, pattern)) open.add(category);
      } else if (known === 'allow') {
        allowed.push([category, claudeRule(category, pattern)]);
      } else {
        result[known!] = [...(result[known!] ?? []), claudeRule(category, pattern)];
      }
    }
  }
  const isOpen = ([category]: [string, string]): boolean => open.has(category) || open.has('*');
  noteWideRules(
    allowed.filter(isOpen).map(([, rule]) => rule),
    notes
  );
  const allow = allowed.filter((entry) => !isOpen(entry)).map(([, rule]) => rule);
  if (allow.length > 0) result.allow = allow;
  return Object.keys(result).length > 0 ? result : undefined;
}

function noteWideRules(wide: string[], notes: string[]): void {
  if (wide.length === 0) return;
  notes.push(
    `These allow rules were not taken, because a stricter rule beside them was not: ` +
      `${wide.join(', ')}. Without it they would allow more than before.`
  );
}

/** Why a rule has no place in the settings, if it has none. */
function ruleProblem(category: string, pattern: string, action: unknown): string | undefined {
  // Without the wildcards, because `--token *` has no value
  if (canHaveSecret(pattern.replaceAll('*', ''))) {
    return (
      `A permission of ${category} was not taken, because its pattern has a literal secret or a ` +
      'webhook address. Write the rule again without it.'
    );
  }
  // A compile puts the value of the variable there, and without one the rule gets wider
  if (`${category} ${pattern}`.includes('${')) {
    const name = pattern.includes(':-') ? category : `${category} "${pattern}"`;
    return (
      `The permission ${name} was not taken, because it has "\${" in it, and promptscript.yaml ` +
      'reads that as a variable. Write the rule again without it.'
    );
  }
  if (category !== '*' && ACTIONS.some((name) => name === action)) return undefined;
  return `The permission ${category} "${pattern}" was not taken, check it by hand.`;
}
