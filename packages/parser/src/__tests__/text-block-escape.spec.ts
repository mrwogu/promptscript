import { describe, it, expect } from 'vitest';
import { parse, parseCanonical } from '../parse.js';
import { printProgram } from '../printer.js';

const source = (body: string): string => `@meta {
  id: "t"
  syntax: "1.0.0"
}

@context {
  """
  ${body}
  """
}

@knowledge {
  """
  after
  """
}
`;

function textOf(input: string): unknown[] {
  const result = parse(input, { filename: 't.prs' });
  expect(result.errors).toEqual([]);
  return (result.ast?.blocks ?? []).map((block) =>
    block.content.type === 'TextContent' ? block.content.value : undefined
  );
}

describe('escaped triple quotes in text blocks', () => {
  it.each([
    ['one delimiter', 'Use \\""" docstrings.', 'Use """ docstrings.'],
    ['two delimiters', '\\"""doc\\"""', '"""doc"""'],
    ['a run of four quotes', 'a \\"""" b', 'a """" b'],
    ['a run of six quotes', 'a \\"""\\""" b', 'a """""" b'],
    ['a literal backslash before the quotes', 'a \\\\""" b', 'a \\""" b'],
  ])('decodes %s', (_name, written, expected) => {
    expect(textOf(source(written))).toEqual([expected, 'after']);
  });

  it('keeps a closing delimiter after a backslash when nothing else closes', () => {
    const input = '@meta {\n  id: "t"\n  syntax: "1.0.0"\n}\n\n@context {\n  """C:\\"""\n}\n';

    expect(textOf(input)).toEqual(['C:\\']);
  });

  it('prints text with triple quotes so that it parses back', () => {
    const first = parseCanonical(source('Use \\""" and \\\\""" here.'), { filename: 't.prs' });

    const second = parseCanonical(printProgram(first.ast!), { filename: 't.prs' });

    expect(second.errors).toEqual([]);
    expect(printProgram(second.ast!)).toBe(printProgram(first.ast!));
    expect(printProgram(second.ast!)).toContain('Use \\""" and \\\\""" here.');
  });
});
