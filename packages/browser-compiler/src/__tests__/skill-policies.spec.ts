import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PolicyDefinition } from '@promptscript/core';
import { BrowserCompiler } from '../compiler.js';
import { VirtualFileSystem } from '../virtual-fs.js';

/** Projects with a policy on the changes of a skill, shared with the Node compiler spec. */
interface Row {
  name: string;
  policy: PolicyDefinition;
  files: Record<string, string>;
  errors: string[];
}

const TABLE = JSON.parse(
  readFileSync(
    new URL('../../../compiler/src/__tests__/fixtures/skill-policies.json', import.meta.url),
    'utf8'
  )
) as Row[];

describe.each(['1.4.0', '1.7.0'])('policies in the browser, syntax %s', (syntax) => {
  it.each(TABLE)('$name', async ({ policy, files, errors }) => {
    const fs = new VirtualFileSystem();
    for (const [name, text] of Object.entries(files)) {
      fs.write(name, text.replace('SYNTAX', syntax));
    }
    const compiler = new BrowserCompiler({
      fs,
      validator: { policies: [policy] },
      formatters: [],
    });

    const result = await compiler.compile('project.prs');

    expect(result.errors.map(({ message }) => message)).toEqual(
      errors.map((message) => expect.stringContaining(message))
    );
  });
});
