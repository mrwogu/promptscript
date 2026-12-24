import { mkdir, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { validateCommand } from '../validate.js';
import {
  clearOutput,
  enterProject,
  leaveProject,
  printed,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

describe('findings for import paths', () => {
  let project: string;

  beforeEach(async () => {
    project = await enterProject('prs-paths-');
    await writeConfig('registry:', "  path: './reg'");
    await mkdir('reg/@a', { recursive: true });
    await writeFile('reg/@a/c.prs', '@meta { id: "c" syntax: "1.0.0" }\n');
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  it.each(['1.4.0', '1.5.0', '1.6.0', '1.7.0'])(
    'should report a wrong path at syntax %s',
    async (syntax) => {
      await writeFile(
        '.promptscript/project.prs',
        `@meta { id: "p" syntax: "${syntax}" }\n@use @a/./c\n`
      );
      clearOutput();

      await validateCommand({});

      expect(process.exitCode).toBe(1);
      expect(printed()).toContain('Invalid path reference: "@a/./c"');
    }
  );

  // The rules on "@use" which syntax 1.6.0 and later did not reach
  it.each([
    ['PS013', '@use ./q/../a', 'Path traversal detected'],
    ['PS020', '@use ./a as g\n@use ./b as g', 'Duplicate skill na'],
    ['PS021', '@use ./a(only: ["skills"], exclude: ["context"])', 'mutually exclusive'],
    ['PS021', '@use ./a(only: [])', 'Empty "only" filter'],
    ['PS021', '@use ./a(only: ["nothing"])', 'Unknown block name "nothing"'],
  ])('should report %s for %j at syntax 1.6.0', async (_rule, body, message) => {
    for (const name of ['a', 'b']) {
      await writeFile(`.promptscript/${name}.prs`, `@meta { id: "${name}" syntax: "1.0.0" }\n`);
    }
    await writeFile('.promptscript/project.prs', `@meta { id: "p" syntax: "1.6.0" }\n${body}\n`);
    clearOutput();

    await validateCommand({});

    expect(printed()).toContain(message);
  });

  it('should stop prs compile for a wrong path at syntax 1.6.0', async () => {
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.6.0" }\n@use @a/./c\n'
    );
    clearOutput();

    await compileCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('Invalid path reference');
  });

  it.each([
    ['github.com/o/r/@1.2.0', 'A version cannot follow "/"'],
    ['@x/@1.2.0', 'A version cannot follow "/"'],
  ])('should say why prs lock cannot resolve %s', async (path, reason) => {
    await writeConfig('registries:', "  '@x': https://user:secret@github.com/o/..");
    await writeEntry(`@use ${path}`);
    clearOutput();

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain(reason);
    expect(printed()).not.toContain('secret');
  });
});
