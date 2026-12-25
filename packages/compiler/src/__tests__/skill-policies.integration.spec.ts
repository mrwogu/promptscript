import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PolicyDefinition } from '@promptscript/core';
import { Compiler } from '../compiler.js';

/** Projects with a policy on the changes of a skill, shared with the browser compiler spec. */
interface Row {
  name: string;
  policy: PolicyDefinition;
  files: Record<string, string>;
  errors: string[];
}

const TABLE = JSON.parse(
  readFileSync(new URL('./fixtures/skill-policies.json', import.meta.url), 'utf8')
) as Row[];

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe.each(['1.4.0', '1.7.0'])('policies on the changes of a skill, syntax %s', (syntax) => {
  it.each(TABLE)('$name', async ({ policy, files, errors }) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-skill-policies-'));
    directories.push(root);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text.replace('SYNTAX', syntax));
    }
    const compiler = new Compiler({
      resolver: { registryPath: root, projectRoot: root },
      validator: { policies: [policy] },
      formatters: [],
    });

    const result = await compiler.compile(join(root, 'project.prs'));

    expect(result.errors.map(({ message }) => message)).toEqual(
      errors.map((message) => expect.stringContaining(message))
    );
  });
});
