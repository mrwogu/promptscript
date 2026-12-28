import { describe, expect, it } from 'vitest';
import { compile } from '../index.js';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const TEMPLATE = `@meta { id: "t" syntax: "1.0.0" params: { name: string  strict?: boolean } }
@standards { code: ["{{name}}"] }
`;

const errorsOf = async (body: string, template = TEMPLATE) => {
  const files = new Map([
    ['project.prs', `@meta { id: "p" syntax: "1.0.0" }\n${body}\n`],
    ['template.prs', template],
  ]);
  return (await compile(files, 'project.prs')).errors;
};

describe('the code of an error from the resolver', () => {
  it.each(['@use', '@inherit'])('is kept for the parameters of %s', async (keyword) => {
    for (const [params, code, template] of [
      ['', 'PS2010', TEMPLATE],
      ['(name: "a", other: "b")', 'PS2011', TEMPLATE],
      ['(name: "a", strict: "yes")', 'PS2012', TEMPLATE],
      ['(name: "a")', 'PS2013', TEMPLATE.replace('{{name}}', '{{other}}')],
    ] as const) {
      const errors = await errorsOf(`${keyword} ./template${params}`, template);

      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        code,
        location: { file: 'project.prs', line: 2 },
      });
    }
  });

  it('is PS2001 for a missing file', async () => {
    const errors = await errorsOf('@use ./none');

    expect(errors[0]?.code).toBe('PS2001');
    expect(errors[0]?.message).toBe('File not found: none.prs');
  });

  it('is PS2000 for a syntax error, with the code of the parser as cause', async () => {
    const fs = new VirtualFileSystem({ 'project.prs': '@standards { code: [ }' });

    const [error] = (await new BrowserResolver({ fs }).resolve('project.prs')).errors;

    expect(error?.code).toBe('PS2000');
    expect(error?.cause).toMatchObject({ code: expect.stringMatching(/^PS1\d{3}$/) as string });
  });
});
