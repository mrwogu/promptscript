import { describe, expect, it } from 'vitest';
import {
  exampleFileName,
  fileForImport,
  findUnboundNames,
  isTemplateFile,
  readExampleFiles,
  unusedTemplates,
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

describe('files with params', () => {
  const withParam = (param: string): string => `${META}  params: {\n    ${param}\n  }\n}`;
  const required = withParam('name: string');
  const files = new Map([
    ['required.prs', required],
    ['default.prs', withParam('port: number = 3000')],
    ['optional.prs', withParam('name?: string')],
  ]);

  it('uses the real file when the import gives values or needs none', () => {
    expect(fileForImport(files, 'required.prs', true)).toBe(required);
    expect(fileForImport(files, 'default.prs', false)).toBe(files.get('default.prs'));
    expect(fileForImport(files, 'optional.prs', false)).toBe(files.get('optional.prs'));
  });

  it('leaves the placeholder when a value is missing or the file is not marked', () => {
    expect(fileForImport(files, 'required.prs', false)).toBeUndefined();
    expect(fileForImport(files, 'other.prs', true)).toBeUndefined();
  });

  it('does not count a placeholder as a use of the file', () => {
    const page = new Map([['required.prs', required]]);

    expect(unusedTemplates(page, [new Map([['required.prs', 'placeholder']])])).toEqual([
      'required.prs',
    ]);
    expect(unusedTemplates(page, [new Map([['required.prs', required]])])).toEqual([]);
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
