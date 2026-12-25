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
  cases: { syntax: string; project: string; phases: Record<string, string[]>; warnings: number }[];
}

const TABLE = '../../../resolver/src/__tests__/fixtures/inline-use-skills.json';
const TABLE_TEXT = readFileSync(new URL(TABLE, import.meta.url), 'utf8');
const { files, cases } = JSON.parse(TABLE_TEXT) as Table;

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
  async ({ syntax, project, phases, warnings }) => {
    const warn = vi.fn();

    const { canonicalAst, errors } = await resolveProject(syntax, project, warn);

    expect(errors).toEqual([]);
    const skills = canonicalAst!.blocks.find(({ name }) => name === 'skills')!;
    const content = blockBodyToContent(skills.body) as ObjectContent | MixedContent;
    const { properties } = content;
    const text = 'text' in content ? content.text?.value : undefined;
    expect(text).toBe(project.includes('Intro') ? 'Intro' : undefined);
    const found = Object.entries(properties).map(([name, skill]) => [
      name,
      JSON.stringify(skill).match(/PHASE|OTHER/g) ?? [],
    ]);
    expect(Object.fromEntries(found)).toEqual(phases);
    expect(warn).toHaveBeenCalledTimes(warnings);
  }
);

it('an inline @use in the browser is in the history of a skill of a second block', async () => {
  const project = [
    '@skills { a: { description: "a" content: "a" } }',
    '@skills { c: { description: "c" content: "c" } @use ./phase }',
  ].join('\n');

  const { provenance } = await resolveProject('1.7.0', project);

  const content = provenance.entries.find(({ path }) => path === 'skills.c.content');
  expect(content?.history.map(({ operation }) => operation)).toEqual(['declaration', 'compose']);
});

it('the browser reports a skill name which shadow.prs has in a block with a text', async () => {
  const project = `@skills { a: { description: "o" content: "OWN" } @use ./phase }\n@use ./shadow\n`;

  const { errors } = await resolveProject('1.7.0', project);

  expect(errors.map(({ message }) => message)).toEqual([
    expect.stringContaining('Duplicate skill name(s) detected'),
  ]);
});
