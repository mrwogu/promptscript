import { describe, expect, it } from 'vitest';
import { splitToolList, toolListItem, type Program, type Value } from '@promptscript/core';
import { ClaudeFormatter, FactoryFormatter, GitHubFormatter } from '@promptscript/formatters';
import { validate } from '@promptscript/validator';
import { parse as parseYaml } from 'yaml';

const loc = { file: 'tools.prs', line: 1, column: 1, offset: 0 };
const block = (value: string): Value => ({ type: 'TextContent', value, loc });
const forms: Array<(text: string) => Value> = [
  (text) => text,
  (text) => block(text),
  (text) => [text],
];

function program(tools: Value): Program {
  const properties = { helper: { description: 'd', content: 'c', tools } };
  return {
    type: 'Program',
    uses: [],
    extends: [],
    loc,
    blocks: [
      { type: 'Block', name: 'agents', content: { type: 'ObjectContent', properties, loc }, loc },
    ],
  };
}

function isAccepted(ast: Program): boolean {
  const { errors, warnings } = validate(ast);
  return ![...errors, ...warnings].some(({ ruleId }) => ruleId === 'PS033');
}

/** The tools that the agent file names. A factory string is one comma separated line. */
function written(
  formatter: ClaudeFormatter | FactoryFormatter | GitHubFormatter,
  ast: Program
): string[] {
  const output = formatter.format(ast, { version: 'full' });
  const file = output.additionalFiles!.find(({ path }) => /helper(\.agent)?\.md$/.test(path))!;
  const { tools } = parseYaml(file.content.split('---\n')[1]!) as { tools: string | string[] };
  return typeof tools === 'string' ? splitToolList(tools) : tools;
}

const targets = [
  { formatter: () => new ClaudeFormatter(), expected: (names: string[]) => names },
  { formatter: () => new FactoryFormatter(), expected: (names: string[]) => names },
  {
    formatter: () => new GitHubFormatter(),
    expected: (names: string[]) => [...new Set(names.map((name) => name.toLowerCase()))],
  },
];

/** A seeded generator, so that a failure can be run again. */
function random(seed: number): <T>(items: readonly T[]) => T {
  let state = seed;
  return (items) => {
    state = (state * 48271) % 2147483647;
    return items[state % items.length]!;
  };
}

/** Each token as written, and the name that it stands for. */
const tokens: Array<[string, string]> = [
  ['Read', 'Read'],
  ['Bash(git:*, ls)', 'Bash(git:*, ls)'],
  ['Bash(a:*,\n  b:*)', 'Bash(a:*, b:*)'],
  ["Bash(printf '%s'\r\n- foo)", "Bash(printf '%s' - foo)"],
  ['a "q"', 'a "q"'],
  ["it's", "it's"],
  ['-flag', '-flag'],
  ['x #y', 'x #y'],
  ['a: b', 'a: b'],
  ['*', '*'],
  ['constructor', 'constructor'],
  ['__proto__', '__proto__'],
  ['toString', 'toString'],
];

function check(text: string, names: string[], item = toolListItem(text)): void {
  for (const [index, form] of forms.entries()) {
    const ast = program(form(text));
    // One list item names one tool, which may be the item as written.
    const itemNames = item === undefined ? [] : [item];
    const listNames = index < 2 ? names : itemNames;
    const accepted = listNames.length > 0;
    expect(isAccepted(ast), JSON.stringify([index, text])).toBe(accepted);
    if (!accepted) continue;
    for (const { formatter, expected } of targets) {
      const target = formatter();
      expect(written(target, ast), JSON.stringify([target.name, index, text])).toEqual(
        expected(listNames)
      );
    }
  }
}

describe('agent tool lists, from the text to the agent file', { timeout: 60_000 }, () => {
  it('keeps the names of generated lists', () => {
    const pick = random(1);
    for (let run = 0; run < 300; run++) {
      const chosen = [...new Set(Array.from({ length: pick([1, 1, 2, 3]) }, () => pick(tokens)))];
      const separator = pick([', ', ',', '\n', '\r\n', '\n- ', ',\r\n- ', '\n\n  - ']);
      const text = `${pick(['', '- ', '  ', '\n'])}${chosen.map(([token]) => token).join(separator)}${pick(['', ',', '\n', '\n-'])}`;

      const expected = [...new Set(chosen.map(([, name]) => name))];
      // Only a list with one token is one item.
      check(text, expected, expected.length === 1 ? expected[0] : undefined);
    }
  });

  it('keeps an item whose parenthesis inside quotes splits it', () => {
    for (const item of ["Bash(echo ':)', x)", 'Bash(grep ")" , a:*)', "Bash(x ')', 'y, z')"]) {
      const ast = program([item, 'Read']);

      expect(isAccepted(ast), item).toBe(true);
      for (const { formatter, expected } of targets) {
        const target = formatter();
        expect(written(target, ast), target.name).toEqual(expected([item, 'Read']));
      }
    }
  });

  const quoted = [
    "Bash(echo ':)', x)",
    'Bash(grep ")" , a:*, b)',
    "Bash(x ')', 'y, z')",
    "Bash(echo '),x')",
  ];

  it.each(quoted)('reads %s behind a marker, and not joined with another tool', (item) => {
    for (const source of [item, `- ${item}`, `  - - ${item}`]) {
      expect(toolListItem(source), source).toBe(item);
      expect(toolListItem(toolListItem(source)!), source).toBe(item);
      expect(isAccepted(program([source])), source).toBe(true);
      for (const { formatter, expected } of targets) {
        expect(written(formatter(), program([source])), source).toEqual(expected([item]));
      }
    }
    for (const joined of [`Read, ${item}`, `${item}, Read`, `${item}, Bash(b)`]) {
      expect(toolListItem(joined), joined).toBeUndefined();
      expect(isAccepted(program([joined])), joined).toBe(false);
    }
  });

  it('agrees with itself on generated text', () => {
    const pick = random(7);
    const parts = ['a', 'B', ' ', '(', ')', ',', '-', '- ', '\n', '\r\n', "'", '"', ':', '#'];
    for (let run = 0; run < 1500; run++) {
      const text = Array.from({ length: pick([1, 2, 4, 8, 12]) }, () => pick(parts)).join('');
      const names = splitToolList(text);
      const item = toolListItem(text);
      if (item !== undefined) expect(toolListItem(item), JSON.stringify(text)).toBe(item);
      for (const name of names) expect(splitToolList(name), JSON.stringify(text)).toEqual([name]);
      // Repeated names are dropped by some targets and kept by others.
      if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) continue;

      check(text, names);
    }
  });
});
