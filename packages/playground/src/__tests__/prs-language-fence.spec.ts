import { describe, it, expect } from 'vitest';
import { prsLanguageDefinition } from '../utils/prs-language';

interface Guarded {
  token: string;
  next?: string;
  switchTo?: string;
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

/** Put the parameters of a state in place of `$S2` and `$S3`. */
function withParameters(text: string, parameters: string[]): string {
  return text.replace(/\$S(\d)/g, (_, index: string) => parameters[Number(index) - 2] ?? '');
}

/** Change the stack as the `next` or `switchTo` of a rule says. */
function move(stack: string[], next: string, match: RegExpExecArray, switching: boolean): void {
  const parameters = stack.at(-1)!.split('.').slice(1);
  if (next === '@pop') stack.pop();
  else if (next === '@popall') stack.length = 1;
  else if (next.startsWith('@')) {
    const state = withParameters(next.slice(1), parameters).replace(
      /\$(\d)/,
      (_, group: string) => match[Number(group)]!
    );
    if (switching) stack.pop();
    stack.push(state);
  }
}

/** Apply the first rule of the current state that matches; returns the length consumed. */
function step(stack: string[], line: string, position: number): number {
  const escapes = (prsLanguageDefinition['escapes'] as RegExp).source;
  const [name, ...parameters] = stack.at(-1)!.split('.');
  for (const [pattern, action, shorthand] of rulesOf(name!)) {
    if (pattern.source.startsWith('^') && position > 0) continue;
    const source = withParameters(
      pattern.source.replace(/^\^/, '').replace('@escapes', escapes),
      parameters
    );
    const match = new RegExp(`^(?:${source})`).exec(line.slice(position));
    if (!match) continue;
    const chosen = guardedAction(action, match[1], parameters[0]);
    const next = chosen.next ?? chosen.switchTo ?? shorthand;
    // Monarch takes an empty match only when it changes the state.
    if (!match[0] && !next) continue;
    if (next) move(stack, next, match, Boolean(chosen.switchTo));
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
      `fencedCode.${fence}.\`\`\``,
      `fencedCode.${fence}.\`\`\``,
      inside,
      inside,
      'root',
    ]);
  });

  const five = '"'.repeat(5);
  const triple = '"'.repeat(3);

  it.each([
    ['a plain fence', '```'],
    ['a fence with a language', '```ts'],
    ['a slot', '{{'],
    ['a started slot', '{{input.name'],
  ])('ends at the closing quotes inside %s left open', (_name, opener) => {
    for (const quotes of [fence, triple]) {
      const states = statesAfter([quotes, opener, 'x', `  ${quotes}`]);

      expect(states.at(-1)).toBe('root');
    }
  });

  it.each(['```', '```ts', '{{'])('ignores a shorter run of quotes inside %s', (opener) => {
    const states = statesAfter([five, opener, fence, triple]);

    expect(states.at(-1)).not.toBe('root');
    expect(states.at(-1)).toBe(states[1]);
    expect(statesAfter([five, opener, five]).at(-1)).toBe('root');
  });

  it.each(['```', '```ts'])('ends a triple quote block with text before it in %s', (opener) => {
    expect(statesAfter([triple, opener, `x ${triple}`]).at(-1)).toBe('root');
  });

  it('returns to the block after closed code and a closed slot', () => {
    for (const quotes of [fence, triple]) {
      const states = statesAfter([quotes, '```', 'x', '```', '{{a.b}}', quotes]);

      expect(states.at(-2)).not.toBe('root');
      expect(states.at(-1)).toBe('root');
    }
  });
});
