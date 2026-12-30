import { describe, expect, it } from 'vitest';
import { compile } from '../index.js';

describe('indent of a text block', () => {
  it('keeps the indent of code on the first line', async () => {
    const files = new Map([
      [
        'project.prs',
        '@meta { id: "t" syntax: "1.5.0" }\n@context {\n  """\n        a;\n        b;\n\n    Text.\n  """\n}\n',
      ],
    ]);

    const result = await compile(files, 'project.prs', { formatters: ['claude'] });

    expect(result.errors).toEqual([]);
    expect(result.outputs.get('CLAUDE.md')?.content).toContain('    a;\n    b;\n\nText.');
  });
});
