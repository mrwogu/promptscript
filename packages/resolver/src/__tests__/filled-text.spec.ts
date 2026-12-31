import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FilledText } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const TEMPLATE = '@meta { id: "t" syntax: "1.6.0" params: { name: string } }';

describe('the limit for filled text in a project', () => {
  let project: string;

  beforeEach(() => {
    project = realpathSync(mkdtempSync(join(tmpdir(), 'prs-filled-')));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(project, { recursive: true, force: true });
  });

  async function resolve(files: Record<string, string>): Promise<string[]> {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(project, name)), { recursive: true });
      writeFileSync(join(project, name), content);
    }
    const resolver = new Resolver({
      registryPath: join(project, 'registry'),
      localPath: project,
      projectRoot: project,
    });
    const { errors } = await resolver.resolve(join(project, 'project.prs'));
    return errors.map((error) => error.message);
  }

  it('should count parents, imports, inline skills and SKILL.md files together', async () => {
    const add = vi.spyOn(FilledText.prototype, 'add');

    const errors = await resolve({
      'project.prs': `${META}
@inherit ./parent(name: "one")
@use ./part(name: "two")
@skills {
  @use ./phase(name: "three")
  own: { description: "d" name: "four" }
}
`,
      'parent.prs': `${TEMPLATE}\n@context { parent: "{{name}}" }\n`,
      'part.prs': `${TEMPLATE}\n@context { part: "{{name}}" }\n`,
      'phase.prs': `${TEMPLATE}\n@skills { phase: { description: "d" content: "{{name}}" } }\n`,
      'skills/own/SKILL.md':
        '---\nname: own\ndescription: d\nparams:\n  name:\n    type: string\n---\n{{name}}\n',
    });

    expect(errors).toEqual([]);
    expect(new Set(add.mock.calls.map(([text]) => text))).toEqual(
      new Set(['one', 'two', 'three', 'four'])
    );
    expect(new Set(add.mock.contexts).size).toBe(1);
  });

  it.each([
    ['template', { 'part.prs': `${TEMPLATE}\n@context { t: "${'{{name}}'.repeat(110)}" }\n` }],
    [
      'SKILL.md',
      {
        'part.prs': `${TEMPLATE}\n@skills { own: { description: "d" name: "{{name}}" } }\n`,
        'skills/own/SKILL.md': `---\nname: own\ndescription: d\nparams:\n  name:\n    type: string\n---\n${'{{name}}'.repeat(110)}\n`,
      },
    ],
  ])('should be an error of the project for a %s', async (_name, files) => {
    const errors = await resolve({
      'project.prs': `${META}\n@use ./part(name: "${'x'.repeat(1_000_000)}")\n`,
      ...files,
    }).catch((error: unknown) => [String(error)]);

    expect(errors.join('\n')).toContain("Parameter 'name' fills too much text in");
  });
});
