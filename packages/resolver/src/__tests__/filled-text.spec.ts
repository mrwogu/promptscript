import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FilledText } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const TEMPLATE = '@meta { id: "t" syntax: "1.6.0" params: { name: string } }';
const TOO_MUCH = "Parameter 'name' fills too much text";

describe('the limit for filled text in a project', () => {
  let project: string;

  beforeEach(() => {
    project = realpathSync(mkdtempSync(join(tmpdir(), 'prs-filled-')));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(project, { recursive: true, force: true });
  });

  function resolverFor(files: Record<string, string>): Resolver {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(project, name)), { recursive: true });
      writeFileSync(join(project, name), content);
    }
    return new Resolver({
      registryPath: join(project, 'registry'),
      localPath: project,
      projectRoot: project,
    });
  }

  async function resolve(files: Record<string, string>): Promise<string[]> {
    const resolver = resolverFor(files);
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

  /** Let the counter reach its limit when it sees `last` after `first`. */
  function limitAfter(first: string, last: string): void {
    const add = FilledText.prototype.add;
    const seen = new Set<FilledText>();
    vi.spyOn(FilledText.prototype, 'add').mockImplementation(function (
      this: FilledText,
      value,
      ...rest
    ) {
      if (value === first) seen.add(this);
      if (value === last && seen.has(this)) Reflect.set(this, 'size', Infinity);
      add.call(this, value, ...rest);
    });
  }

  it.each([
    ['imports', '@use ./part(name: "VALUE")\n'],
    ['parents', '@inherit ./part(name: "VALUE")\n'],
  ])('should not keep an error of the limit for another entry, with %s', async (_name, line) => {
    limitAfter('one', 'two');
    const resolver = resolverFor({
      'both.prs': `${META}\n@use ./a\n@use ./b\n@use ./b as again\n`,
      'only.prs': `${META}\n@use ./b\n`,
      'a.prs': `${META}\n${line.replace('VALUE', 'one')}`,
      'b.prs': `${META}\n${line.replace('VALUE', 'two')}`,
      'part.prs': `${TEMPLATE}\n@context { part: "{{name}}" }\n`,
    });

    const both = await resolver.resolve(join(project, 'both.prs'));
    const only = await resolver.resolve(join(project, 'only.prs'));

    expect(both.errors.map((error) => error.message).join()).toContain(TOO_MUCH);
    expect(only.errors).toEqual([]);
    expect(JSON.stringify(only.ast)).toContain('two');
  });

  it('should be an error in the result for a template', async () => {
    const errors = await resolve({
      'project.prs': `${META}\n@use ./part(name: "${'x'.repeat(1_000_000)}")\n`,
      'part.prs': `${TEMPLATE}\n@context { t: "${'{{name}}'.repeat(110)}" }\n`,
    });

    expect(errors).toEqual([
      expect.stringContaining(`${TOO_MUCH} in '${join(project, 'part.prs')}'`),
    ]);
  });

  it('should name the SKILL.md and the place of the argument', async () => {
    const resolution = resolve({
      'project.prs': `${META}\n@skills {\n  own: { description: "d" name: "${'x'.repeat(1_000_000)}" }\n}\n`,
      'skills/own/SKILL.md': `---\nname: own\ndescription: d\nparams:\n  name:\n    type: string\n---\n${'{{name}}'.repeat(110)}\n`,
    });

    await expect(resolution).rejects.toMatchObject({
      message: expect.stringContaining(
        `${TOO_MUCH} in '${join(project, 'skills/own/SKILL.md')}'`
      ) as string,
      location: { file: join(project, 'project.prs'), line: 3 },
    });
  });
});
