import { describe, it, expect } from 'vitest';
import { compile } from '../index.js';

const HEADER = '@meta {\n  id: "p"\n  syntax: "1.5.0"\n}\n';
const NO_REMOTE =
  'The playground does not load files from Git or a registry. ' +
  'Add the file to the project, or use the CLI.';

async function errorsOf(body: string, others: Record<string, string> = {}, bundledRegistry = true) {
  const result = await compile({ 'project.prs': HEADER + body, ...others }, 'project.prs', {
    bundledRegistry,
  });
  return result.errors.map(({ message, location }) => ({ message, line: location?.line }));
}

describe('an import which the browser cannot load', () => {
  it.each([
    ['a registry alias', '@acme/standards'],
    ['a Git host', 'github.com/acme/skills/review@1.2.0'],
    ['a Markdown file of a Git host', 'github.com/acme/skills/blob/main/review.md'],
  ])('says that %s is not loaded, at the line of the import', async (_, path) => {
    const errors = await errorsOf(`\n@use ${path}\n`);

    expect(errors).toEqual([{ message: `Cannot load "${path}". ${NO_REMOTE}`, line: 6 }]);
  });

  it('says that a Markdown file is not loaded, also when the project has it', async () => {
    const errors = await errorsOf('@use ./notes.md\n', { 'notes.md': '# Notes' });

    expect(errors).toEqual([
      {
        message:
          'Cannot load "./notes.md". The playground does not load Markdown files, use the CLI.',
        line: 5,
      },
    ]);
  });

  it('keeps "File not found" for a missing file of the project, with the line', async () => {
    const errors = await errorsOf('@use ./missing\n');

    expect(errors).toEqual([{ message: 'File not found: missing.prs', line: 5 }]);
  });

  it('says "File not found" for a wrong name in the bundled namespace', async () => {
    const errors = await errorsOf('@use @core/typo\n');

    expect(errors).toEqual([{ message: 'File not found: @core/typo.prs', line: 5 }]);
  });

  it('says that @core is not loaded when the bundled files are off', async () => {
    const errors = await errorsOf('@use @core/base\n', {}, false);

    expect(errors).toEqual([{ message: `Cannot load "@core/base". ${NO_REMOTE}`, line: 5 }]);
  });

  it('covers @inherit', async () => {
    const errors = await errorsOf('@inherit @acme/base\n');

    expect(errors).toEqual([{ message: `Cannot load "@acme/base". ${NO_REMOTE}`, line: 5 }]);
  });

  it('covers an inline @use in a skill', async () => {
    const errors = await errorsOf(
      '@skills {\n  ship: {\n    description: "Ship"\n    content: "Ship it"\n  }\n  @use github.com/acme/skills/test\n}\n'
    );

    expect(errors[0]?.message).toContain(NO_REMOTE);
    expect(errors[0]?.line).toBe(10);
  });

  it('still loads a bundled and a local import', async () => {
    const errors = await errorsOf('@inherit @core/base\n@use ./local\n', {
      'local.prs': '@restrictions {\n  - "No secrets"\n}\n',
    });

    expect(errors).toEqual([]);
  });
});
