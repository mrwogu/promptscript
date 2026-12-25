import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Compiler } from '../compiler.js';
import { skillPathMatrix, skillPolicyMatrix } from './fixtures/skill-policy-matrix.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('who a policy judges for a change of a skill', () => {
  it.each(skillPolicyMatrix())('$name', async ({ policy, files, findings }) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-skill-matrix-'));
    directories.push(root);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
    const compiler = new Compiler({
      resolver: { registryPath: root, projectRoot: root },
      validator: { policies: [policy] },
      formatters: [],
    });

    const result = await compiler.compile(join(root, 'project.prs'));

    const messages = result.errors.map(({ message }) => message);
    // A `@skills` block with a text is an error of its own, and the policy still reads it
    const found = messages.filter((message) => !message.includes('unsupported mixed content'));
    expect(found.filter((message) => !message.startsWith('[p] '))).toEqual([]);
    expect(found).toHaveLength(findings);
  });
});

describe('the paths of a skill', () => {
  it.each(skillPathMatrix())('$name', async ({ policy, files, found }) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-skill-matrix-'));
    directories.push(root);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
    const compiler = new Compiler({
      resolver: { registryPath: root, projectRoot: root },
      validator: { policies: [policy] },
      formatters: [],
    });

    const result = await compiler.compile(join(root, 'project.prs'));

    const messages = result.errors.map(({ message }) => message);
    expect(messages.filter((message) => !message.startsWith('[p] '))).toEqual([]);
    expect(messages.length > 0, messages.join('\n')).toBe(found);
  });
});
