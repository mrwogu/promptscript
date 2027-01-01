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
/** Tools which one rule of Claude Code can be about, by the name of that rule. */
const GROUPS = new Map([
  ['Edit', ['edit', 'write', 'notebookedit']],
  ['Read', ['read', 'glob', 'grep']],
]);
const MCP_GROUP = 'mcp__*';
const ACTIONS = ['allow', 'ask', 'deny'] as const;

/** What a rule of a category is checked together with. */
function groupOf(category: string): string {
  const name = category.toLowerCase();
  // A rule can be for a server, for one of its tools or for many of them
  if (name.startsWith('mcp__')) return MCP_GROUP;
  const group = [...GROUPS].find(([, categories]) => categories.includes(name));
  return group?.[0] ?? TOOLS.get(name) ?? category;
}

/** Nobody expects that the rules of another server are gone too. */
const MCP_REASON =
  ' This also removes the rules for other MCP servers, because a rule can be for one tool, a whole ' +
  'server or all of them. Add those which you still want to settings.permissions of the claude target.';

function groupLabel(group: string): string {
  if (group === MCP_GROUP) return 'all MCP tools (mcp__*)';
  const categories = GROUPS.get(group);
  return categories ? `${group} (${categories.join(', ')})` : group;
}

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
  const { permission } = json;
  const isOneAction = permission !== undefined && !isTable(permission);
  const rules = copyOfRules(isOneAction ? { '*': permission } : tableOf(permission));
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
  const names = Object.keys(json).filter(
    (key) => !['permission', '$schema', 'version'].includes(key)
  );
  const sections = names.filter((key) => isTable(json[key]));
  const unknown = names.filter((key) => !sections.includes(key));
  if (unknown.length > 0) {
    notes.push(
      `These parts of the permissions are not known, so they were not taken: ${unknown.join(', ')}.`
    );
  }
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
  /** Groups with a rule against something which was not taken, and the categories of these rules */
  const open = new Map<string, Set<string>>();
  const allowed: AllowRule[] = [];
  for (const [category, patterns] of Object.entries(rulesForClaude(json, notes))) {
    for (const [pattern, action] of Object.entries(patternsOf(patterns))) {
      const known = ACTIONS.find((name) => name === action);
      const problem = ruleProblem(category, pattern, action);
      if (problem) {
        notes.push(problem);
        // Without `*` as the category and the pattern Claude Code asks, so that is not wider
        if (known !== 'allow' && !isEverything(category, pattern)) {
          const group = groupOf(category);
          open.set(group, new Set([...(open.get(group) ?? []), category]));
        }
      } else if (known === 'allow') {
        allowed.push({ group: groupOf(category), rule: claudeRule(category, pattern) });
      } else {
        const rules = result[known!] ?? [];
        rules.push(claudeRule(category, pattern));
        result[known!] = rules;
      }
    }
  }
  noteWideRules(allowed, open, notes);
  const allow = allowed
    .filter(({ group }) => !open.has(group) && !open.has('*'))
    .map(({ rule }) => rule);
  if (allow.length > 0) result.allow = allow;
  return Object.keys(result).length > 0 ? result : undefined;
}

interface AllowRule {
  group: string;
  rule: string;
}

function noteWideRules(
  allowed: readonly AllowRule[],
  open: ReadonlyMap<string, ReadonlySet<string>>,
  notes: string[]
): void {
  for (const group of new Set(allowed.map((entry) => entry.group))) {
    const lost = [...(open.get(group) ?? []), ...(open.get('*') ?? [])];
    if (lost.length === 0) continue;
    const rules = allowed.filter((entry) => entry.group === group).map(({ rule }) => rule);
    notes.push(
      `These allow rules were not taken: ${rules.join(', ')}. A deny or ask rule of ` +
        `${lost.join(', ')} has no place, and Claude Code checks it together with ` +
        `${groupLabel(group)}. Without it they would allow more than before.` +
        (group === MCP_GROUP ? MCP_REASON : '')
    );
  }
}

/** Why a rule has no place in the settings, if it has none. */
function ruleProblem(category: string, pattern: string, action: unknown): string | undefined {
  // Without the wildcards, because `--token *` has no value
  if (canHaveSecret(pattern.replaceAll('*', ''))) {
    return (
      `A permission of ${category} was not taken, because its pattern can have a literal secret or ` +
      'a webhook address. Write the rule again without it, or add it to settings.permissions of the ' +
      'claude target yourself.'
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
  if (category !== '*' && ACTIONS.includes(action as (typeof ACTIONS)[number])) return undefined;
  return `The permission ${category} "${pattern}" was not taken, check it by hand.`;
}
