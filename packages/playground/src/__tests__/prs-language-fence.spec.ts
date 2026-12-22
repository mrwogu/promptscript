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

/**
 * Step the Monarch tokenizer over lines, with parameterized states such as
 * `fencedString.""""` and the `$1==$S2` case guard. Returns the state after
 * every line.
 */
function statesAfter(lines: string[]): string[] {
  const escapes = (prsLanguageDefinition['escapes'] as RegExp).source;
  const stack = ['root'];
  return lines.map((line) => {
    let position = 0;
    while (position < line.length) {
      const state = stack[stack.length - 1]!;
      const [name, parameter] = state.split('.');
      let advanced = false;
      for (const [pattern, action, shorthand] of rulesOf(name!)) {
        if (pattern.source.startsWith('^') && position > 0) continue;
        const source = pattern.source.replace(/^\^/, '').replace('@escapes', escapes);
        const match = new RegExp(`^(?:${source})`).exec(line.slice(position));
        if (!match || match[0].length === 0) continue;
        let chosen = typeof action === 'string' ? { token: action } : action;
        if (chosen.cases) {
          const guarded = match[1] === parameter ? chosen.cases['$1==$S2'] : undefined;
          chosen = (guarded ?? chosen.cases['@default']) as Guarded;
          if (typeof chosen === 'string') chosen = { token: chosen };
        }
        const next = chosen.next ?? shorthand;
        if (next === '@pop') stack.pop();
        else if (next?.startsWith('@'))
          stack.push(next.slice(1).replace(/\$(\d)/, (_, group: string) => match[Number(group)]!));
        position += match[0].length;
        advanced = true;
        break;
      }
      if (!advanced) position++;
    }
    return stack[stack.length - 1]!;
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
});
