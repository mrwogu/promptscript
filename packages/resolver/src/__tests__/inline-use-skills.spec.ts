import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockBodyToContent, noopLogger, type CanonicalProgram } from '@promptscript/core';
import { Resolver } from '../resolver.js';

/** A project with the texts of the phases in each skill, shared with the browser resolver spec. */
interface Row {
  syntax: string;
  project: string;
  phases: Record<string, string[]>;
  warnings: number;
}

const TABLE = JSON.parse(
  readFileSync(new URL('./fixtures/inline-use-skills.json', import.meta.url), 'utf8')
) as { files: Record<string, string>; cases: Row[] };

/** The texts of the phases in each skill. */
function phasesOf(ast: CanonicalProgram | null): Record<string, string[]> {
  const block = ast?.blocks.find(({ name }) => name === 'skills');
  const content = block && blockBodyToContent(block.body);
  if (!content || !('properties' in content)) return {};
  return Object.fromEntries(
    Object.entries(content.properties).map(([name, skill]) => [
      name,
      [...JSON.stringify(skill).matchAll(/PHASE|OTHER/g)].map(([text]) => text),
    ])
  );
}

/** The free text beside the skills. */
function textOf(ast: CanonicalProgram | null): string | undefined {
  const block = ast?.blocks.find(({ name }) => name === 'skills');
  const content = block && blockBodyToContent(block.body);
  return content && 'text' in content ? content.text?.value : undefined;
}

describe('the skills which get the phases of an inline @use', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-inline-use-')));
    await mkdir(join(root, 'lib'));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it.each(TABLE.cases)(
    'should be the ones of its block: $syntax $project',
    async ({ syntax, project, phases, warnings }) => {
      const warn = vi.fn();

      const { canonicalAst, errors } = await resolveProject(syntax, project, warn);

      expect(errors).toEqual([]);
      expect(phasesOf(canonicalAst)).toEqual(phases);
      expect(textOf(canonicalAst)).toBe(project.includes('Intro') ? 'Intro' : undefined);
      expect(warn).toHaveBeenCalledTimes(warnings);
    }
  );

  async function resolveProject(syntax: string, project: string, warn = vi.fn()) {
    await writeFile(join(root, 'project.prs'), `@meta { id: "t" syntax: "${syntax}" }\n${project}`);
    for (const [name, text] of Object.entries(TABLE.files)) {
      await writeFile(join(root, name), text.replace('SYNTAX', syntax));
    }
    const resolver = new Resolver({
      registryPath: root,
      projectRoot: root,
      localPath: root,
      logger: { ...noopLogger, warn },
    });
    return resolver.resolve(join(root, 'project.prs'));
  }

  it('should be in the history of a skill of a second block', async () => {
    const project = [
      '@skills { a: { description: "a" content: "a" } }',
      '@skills { c: { description: "c" content: "c" } @use ./phase }',
    ].join('\n');

    const { provenance } = await resolveProject('1.7.0', project);

    const content = provenance.entries.find(({ path }) => path === 'skills.c.content');
    expect(content?.history.map(({ operation }) => operation)).toEqual(['declaration', 'compose']);
  });

  it('should report a skill name which shadow.prs has in a block with a text', async () => {
    const project = `@skills { a: { description: "o" content: "OWN" } @use ./phase }\n@use ./shadow\n`;

    const { errors } = await resolveProject('1.7.0', project);

    expect(errors.map(({ message }) => message)).toEqual([
      expect.stringContaining('Duplicate skill name(s) detected'),
    ]);
  });
});
