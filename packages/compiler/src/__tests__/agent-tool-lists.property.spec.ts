import { describe, expect, it } from 'vitest';
import { splitToolList, toolListItem, type Program, type Value } from '@promptscript/core';
import { ClaudeFormatter, FactoryFormatter, GitHubFormatter } from '@promptscript/formatters';
import { allRules, Validator } from '@promptscript/validator';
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

// Only PS033 is read here, and the other rules took most of the time of a case.
const validator = new Validator({
  disableRules: allRules.map(({ id }) => id).filter((id) => id !== 'PS033'),
});

function isAccepted(ast: Program): boolean {
  const { errors, warnings } = validator.validate(ast);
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

function check(
  text: string,
  names: string[],
  item = toolListItem(text),
  checked = [...forms.keys()]
): void {
  for (const index of checked) {
    const ast = program(forms[index]!(text));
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

  const pickPart = random(7);
  const parts = ['a', 'B', ' ', '(', ')', ',', '-', '- ', '\n', '\r\n', "'", '"', ':', '#'];
  const generated = [
    ...new Set(
      Array.from({ length: 1500 }, () =>
        Array.from({ length: pickPart([1, 2, 4, 8, 12]) }, () => pickPart(parts)).join('')
      )
    ),
  ];

  it('agrees with itself on generated text', () => {
    for (const text of generated) {
      const item = toolListItem(text);
      if (item !== undefined) expect(toolListItem(item), JSON.stringify(text)).toBe(item);
      for (const name of splitToolList(text)) {
        expect(splitToolList(name), JSON.stringify(text)).toEqual([name]);
      }
    }
  });

  // One case for each form: all of them in one case came close to the time limit.
  it.each([...forms.keys()])('writes the names of generated text, form %i', (form) => {
    for (const text of generated) {
      const names = splitToolList(text);
      // Repeated names are dropped by some targets and kept by others.
      if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) continue;

      check(text, names, toolListItem(text), [form]);
    }
  });
});
