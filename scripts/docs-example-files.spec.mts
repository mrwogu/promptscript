import { describe, expect, it } from 'vitest';
import {
  exampleFileName,
  fileForImport,
  findUnboundNames,
  isTemplateFile,
  needsItsFolder,
  readExampleFiles,
  unusedTemplates,
  withNestedFiles,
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

  it('rejects the name of the example itself', () => {
    expect(() => readExampleFiles(named('example.prs', 'a'))).toThrow('choose another one');
  });
});

describe('needsItsFolder', () => {
  const relative = `${META}}\n@use ./b`;

  it('is true only for a relative import of a file in a folder', () => {
    expect(needsItsFolder('phases/a.prs', relative)).toBe(true);
    expect(needsItsFolder('a.prs', relative)).toBe(false);
    expect(needsItsFolder('phases/a.prs', `${META}}\n@use @stacks/app`)).toBe(false);
    expect(needsItsFolder('phases/a.prs', '@meta {')).toBe(false);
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

describe('withNestedFiles', () => {
  const rules = `${META}  params: {\n    port: number\n  }\n}`;

  /** All files of the page with the files which its entry imports. */
  function nested(page: Record<string, string>, imported: string[]): string[] {
    const pageFiles = new Map(Object.entries(page));
    const start = new Map(imported.map((name) => [name, pageFiles.get(name)!]));
    return [...withNestedFiles(start, pageFiles).keys()];
  }

  it.each([
    ['@inherit ./rules(port: 1)'],
    ['@use ./rules.prs(port: 1)'],
    ['@skills {\n  a: { description: "a" }\n  @use ./rules(port: 1)\n}'],
  ])('adds the file of %j', (line) => {
    const page = { 'base.prs': `${META}}\n${line}`, 'rules.prs': rules, 'other.prs': META };

    expect(nested(page, ['base.prs'])).toEqual(['base.prs', 'rules.prs']);
  });

  it('follows more levels and stops at a cycle', () => {
    const page = {
      'a.prs': `${META}}\n@use ./b`,
      'b.prs': `${META}}\n@use ./c`,
      'c.prs': `${META}}\n@use ./a\n@use ./c`,
    };

    expect(nested(page, ['a.prs'])).toEqual(['a.prs', 'b.prs', 'c.prs']);
  });

  it('starts a relative path at the folder of the file and drops a version', () => {
    const page = {
      'phases/a.prs': `${META}}\n@use ./b\n@use ../c\n@use @stacks/app@1.0.0`,
      'phases/b.prs': META,
      'c.prs': META,
      '@stacks/app.prs': META,
      'b.prs': META,
    };

    expect(nested(page, ['phases/a.prs'])).toEqual([
      'phases/a.prs',
      'phases/b.prs',
      'c.prs',
      '@stacks/app.prs',
    ]);
  });

  it('leaves out a file which misses a value', () => {
    const page = { 'base.prs': `${META}}\n@use ./rules`, 'rules.prs': rules };

    expect(nested(page, ['base.prs'])).toEqual(['base.prs']);
  });

  it('takes the real file in place of a placeholder, but does not read a placeholder', () => {
    const base = `${META}}\n@use ./rules(port: 1)`;
    const pageFiles = new Map([
      ['base.prs', base],
      ['rules.prs', rules],
    ]);

    const replaced = new Map([
      ['rules.prs', 'placeholder'],
      ['base.prs', base],
    ]);

    expect(withNestedFiles(replaced, pageFiles).get('rules.prs')).toBe(rules);
    expect([...withNestedFiles(new Map([['base.prs', 'placeholder']]), pageFiles)]).toEqual([
      ['base.prs', 'placeholder'],
    ]);
  });

  it('adds nothing for a file which does not parse', () => {
    expect(nested({ 'base.prs': '@meta {' }, ['base.prs'])).toEqual(['base.prs']);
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
