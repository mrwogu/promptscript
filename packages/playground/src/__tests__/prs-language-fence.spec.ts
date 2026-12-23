import { describe, it, expect } from 'vitest';
import { prsLanguageDefinition } from '../utils/prs-language';

interface Guarded {
  token: string;
  next?: string;
  cases?: Record<string, Guarded | string>;
}

type MonarchRule = [RegExp, Guarded | string, string?];

function rulesOf(state: string): MonarchRule[] {
  const tokenizer = prsLanguageDefinition.tokenizer as unknown as Record<string, unknown[]>;
  return tokenizer[state]!.flatMap((rule) =>
    Array.isArray(rule)
      ? [rule as MonarchRule]
      : rulesOf((rule as { include: string }).include.slice(1))
  );
}

function guardedAction(action: Guarded | string, group?: string, parameter?: string): Guarded {
  const plain = typeof action === 'string' ? { token: action } : action;
  if (!plain.cases) return plain;
  const same = group === parameter ? plain.cases['$1==$S2'] : undefined;
  const chosen = same ?? plain.cases['@default']!;
  return typeof chosen === 'string' ? { token: chosen } : chosen;
}

/** Apply the first rule of the current state that matches; returns the length consumed. */
function step(stack: string[], line: string, position: number): number {
  const escapes = (prsLanguageDefinition['escapes'] as RegExp).source;
  const [name, parameter] = stack.at(-1)!.split('.');
  for (const [pattern, action, shorthand] of rulesOf(name!)) {
    if (pattern.source.startsWith('^') && position > 0) continue;
    const source = pattern.source.replace(/^\^/, '').replace('@escapes', escapes);
    const match = new RegExp(`^(?:${source})`).exec(line.slice(position));
    if (!match) continue;
    const next = guardedAction(action, match[1], parameter).next ?? shorthand;
    // Monarch takes an empty match only when it changes the state.
    if (!match[0] && !next) continue;
    if (next === '@pop') stack.pop();
    else if (next?.startsWith('@')) {
      stack.push(next.slice(1).replace(/\$(\d)/, (_, group: string) => match[Number(group)]!));
    }
    return match[0].length;
  }
  return 1;
}

/**
 * Step the Monarch tokenizer over lines, with parameterized states such as
 * `fencedString.""""` and the `$1==$S2` case guard. Returns the state after
 * every line.
 */
function statesAfter(lines: string[]): string[] {
  const stack = ['root'];
  return lines.map((line) => {
    let position = 0;
    while (position < line.length) position += step(stack, line, position);
    return stack.at(-1)!;
  });
}

describe('long text fence in the Monaco tokenizer', () => {
  const fence = '"'.repeat(4);
  const inside = `fencedString.${fence}`;

  it('stays in the block across triple quotes until the same fence', () => {
    const lines = [
      `@identity { ${fence}  `,
      '  a """ b',
      '  """',
      `  ${'"'.repeat(5)}`,
      `  ${fence} }`,
    ];

    expect(statesAfter(lines)).toEqual([inside, inside, inside, inside, 'root']);
  });

  it('closes only at the start of a line', () => {
    expect(statesAfter([fence, `a ${fence}`])).toEqual([inside, inside]);
  });

  it.each([
    ['text on the opener line', `${fence}a${'"'.repeat(3)}`],
    ['two empty blocks', '"'.repeat(6)],
  ])('does not open a fence for %s', (_name, line) => {
    expect(statesAfter([line])).toEqual(['root']);
  });

  it('keeps slots and fenced code working inside the block', () => {
    const lines = [fence, '```ts', 'const a = 1;', '```', '{{input.name}}', fence];

    expect(statesAfter(lines)).toEqual([
      inside,
      'embeddedCode.ts',
      'embeddedCode.ts',
      inside,
      inside,
      'root',
    ]);
  });

  it.each([
    ['a plain fence', '```'],
    ['a fence with a language', '```ts'],
  ])('ends at the closing quotes inside %s left open', (_name, opener) => {
    const states = statesAfter([fence, opener, 'x', `  ${fence}`]);

    expect(states.at(-1)).toBe('root');
  });
});
