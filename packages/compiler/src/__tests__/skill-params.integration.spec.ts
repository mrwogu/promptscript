import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Compiler } from '../compiler.js';
import type { CompileResult } from '../types.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

async function compile(files: Record<string, string>): Promise<CompileResult> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-skill-params-'));
  directories.push(root);
  mkdirSync(join(root, '.promptscript', 'skills', 'review'), { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(root, name), content);
  }
  const compiler = new Compiler({
    resolver: {
      registryPath: root,
      projectRoot: root,
      localPath: join(root, '.promptscript'),
    },
    formatters: ['claude'],
  });
  return compiler.compile(join(root, 'p.prs'));
}

const skill =
  '---\nname: review\ndescription: d\nparams:\n  language:\n    type: string\n---\nBODY {{language}} end.\n';

describe('skill parameters', () => {
  it('should fill a parameter from the parameters of the parent', async () => {
    const result = await compile({
      '.promptscript/skills/review/SKILL.md': skill,
      'b.prs':
        '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n@skills { review: { params: { language: {{lang}} } } }\n',
      'p.prs': '@meta { id: "p" syntax: "1.6.0" }\n@inherit ./b(lang: "py")\n',
    });

    expect(result.errors).toEqual([]);
    expect([...result.outputs.values()].map((output) => output.content).join()).toContain(
      'BODY py end.'
    );
  });

  it('should fail when a required parameter only has a type', async () => {
    const result = await compile({
      '.promptscript/skills/review/SKILL.md': skill,
      'p.prs':
        '@meta { id: "p" syntax: "1.6.0" }\n@skills { review: { params: { language: string } } }\n',
    });

    expect(result.success).toBe(false);
    expect(result.errors.map((error) => error.message).join()).toContain(
      "Missing required skill parameter: language of skill 'review'"
    );
  });
});
