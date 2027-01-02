import { describe, expect, it } from 'vitest';
import {
  exampleFileName,
  findUnboundNames,
  isTemplateFile,
  readExampleFiles,
} from './docs-example-files.mjs';

const FENCE = '```';
const META = '@meta {\n  id: "base"\n  syntax: "1.0.0"\n';

function named(name: string, code: string): string {
  return `<!-- playground-link-file: ${name} -->\n\n${FENCE}promptscript\n${code}\n${FENCE}\n\n`;
}

describe('readExampleFiles', () => {
  it('reads only the fences which have a name', () => {
    const page =
      named('base.prs', 'a') +
      named('@stacks/app.prs', 'b') +
      `${FENCE}promptscript\nc\n${FENCE}\n`;

    expect([...readExampleFiles(page)]).toEqual([
      ['base.prs', 'a'],
      ['@stacks/app.prs', 'b'],
    ]);
  });

  it('rejects two files with one name', () => {
    const page = named('base.prs', 'a') + named('base.prs', 'b');

    expect(() => readExampleFiles(page)).toThrow('base.prs');
  });
});

describe('exampleFileName', () => {
  it('needs the marker right before the fence', () => {
    const page = `<!-- playground-link-file: base.prs -->\n\nText.\n\n${FENCE}prs\na\n${FENCE}\n`;

    expect(exampleFileName(page, page.indexOf(FENCE))).toBeUndefined();
  });
});

describe('isTemplateFile', () => {
  it('is true only for a file with params in its @meta', () => {
    expect(isTemplateFile(`${META}  params: {\n    port: number = 3000\n  }\n}`)).toBe(true);
    expect(isTemplateFile(`${META}}`)).toBe(false);
  });
});

describe('findUnboundNames', () => {
  it('finds each name once over all files', () => {
    expect(findUnboundNames(['{{port}} {{name}}', 'x {{port}}'])).toEqual(['port', 'name']);
  });

  it('leaves runtime slots, escaped braces and expressions', () => {
    const output = '{{input.name}} {{prs.dotDir}} \\{{name}} ${{ github.token }} {{"label"}}';

    expect(findUnboundNames([output])).toEqual([]);
  });
});
