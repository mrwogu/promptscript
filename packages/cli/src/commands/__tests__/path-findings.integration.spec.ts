import { mkdir, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
