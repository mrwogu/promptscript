import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import {
  blockBodyToContent,
  noopLogger,
  type MixedContent,
  type ObjectContent,
} from '@promptscript/core';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

/** Projects with the texts of the phases in each skill, shared with the Node resolver spec. */
interface Table {
  files: Record<string, string>;
  cases: {
    syntax: string;
    project: string;
    phases: Record<string, string[]>;
    warnings: number;
    /** When the CLI has a warning which the browser compiler does not have. */
    browserWarnings?: number;
    /** The operations in the history, by path. */
    history?: Record<string, string[]>;
  }[];
  rejected: { syntax: string; project: string; error: string }[];
}

const TABLE = '../../../resolver/src/__tests__/fixtures/inline-use-skills.json';
const TABLE_TEXT = readFileSync(new URL(TABLE, import.meta.url), 'utf8');
const { files, cases, rejected } = JSON.parse(TABLE_TEXT) as Table;

async function resolveProject(syntax: string, project: string, warn = vi.fn()) {
  const fs = new VirtualFileSystem({
    'project.prs': `@meta { id: "t" syntax: "${syntax}" }\n${project}`,
  });
  for (const [name, text] of Object.entries(files)) fs.write(name, text.replace('SYNTAX', syntax));

  const resolver = new BrowserResolver({ fs, logger: { ...noopLogger, warn } });
  return resolver.resolve('project.prs');
}

it.each(cases)(
  'an inline @use in the browser goes into the skills of its block: $syntax $project',
  async ({ syntax, project, phases, warnings, browserWarnings = warnings, history = {} }) => {
    const warn = vi.fn();

    const { canonicalAst, errors, provenance } = await resolveProject(syntax, project, warn);

    expect(errors).toEqual([]);
    const contents = canonicalAst!.blocks
      .filter(({ name }) => name === 'skills')
      .map(({ body }) => blockBodyToContent(body) as ObjectContent | MixedContent);
    const [content] = contents;
    const text = content && 'text' in content ? content.text?.value : undefined;
    expect(text).toBe(project.includes('Intro') ? 'Intro' : undefined);
    const skills = contents.flatMap(({ properties }) => Object.entries(properties));
    const found = skills.map(([name, skill]) => [
      name,
      JSON.stringify(skill).match(/PHASE|OTHER/g) ?? [],
    ]);
    expect(Object.fromEntries(found)).toEqual(phases);
    expect(warn).toHaveBeenCalledTimes(browserWarnings);
    for (const [path, operations] of Object.entries(history)) {
      const entry = provenance.entries.find((item) => item.path === path);
      expect(entry?.history.map(({ operation }) => operation)).toEqual(operations);
    }
  }
);

it('prints the phases of an import once next to a SKILL.md with the whole text', async () => {
  const meta = '@meta { id: "t" syntax: "1.7.0" }\n';
  const fs = new VirtualFileSystem({
    '@co/p.prs': `${meta}@skills { p: { description: "p" content: "PHASE" } }`,
    '@co/base.prs': `${meta}@skills {\n  s: { description: "d" content: "BODY" }\n  @use ./p\n}`,
    'project.prs': `${meta}@inherit @co/base`,
  });
  const textOf = async (): Promise<string[]> => {
    const resolver = new BrowserResolver({ fs, logger: noopLogger });
    const { canonicalAst, errors } = await resolver.resolve('project.prs');
    expect(errors).toEqual([]);
    const skills = canonicalAst!.blocks.find(({ name }) => name === 'skills')!;
    const { properties } = blockBodyToContent(skills.body) as ObjectContent;
    const { content } = properties['s'] as { content: { value: string } };
    return [content.value, ...(content.value.match(/BODY|PHASE/g) ?? [])];
  };
  const [whole, ...parts] = await textOf();
  expect(parts).toEqual(['BODY', 'PHASE']);

  const file = `---\nname: s\ndescription: d\n---\n${whole}\n`;
  fs.write('.promptscript/skills/s/SKILL.md', file);

  expect(await textOf()).toEqual([whole, ...parts]);
});

it.each(rejected)('the browser has an error for $project', async ({ syntax, project, error }) => {
  const { errors } = await resolveProject(syntax, project);

  expect(errors).toEqual([expect.objectContaining({ message: expect.stringContaining(error) })]);
});
