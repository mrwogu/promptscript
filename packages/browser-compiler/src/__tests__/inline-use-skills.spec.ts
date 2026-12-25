import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { blockBodyToContent, noopLogger, type ObjectContent } from '@promptscript/core';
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
  }[];
}

const TABLE = '../../../resolver/src/__tests__/fixtures/inline-use-skills.json';
const TABLE_TEXT = readFileSync(new URL(TABLE, import.meta.url), 'utf8');
const { files, cases } = JSON.parse(TABLE_TEXT) as Table;

it.each(cases)(
  'an inline @use in the browser goes into the skills of its block: $syntax $project',
  async ({ syntax, project, phases, warnings, browserWarnings = warnings }) => {
    const warn = vi.fn();
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "t" syntax: "${syntax}" }\n${project}`,
    });
    for (const [name, text] of Object.entries(files))
      fs.write(name, text.replace('SYNTAX', syntax));

    const resolver = new BrowserResolver({ fs, logger: { ...noopLogger, warn } });
    const { canonicalAst, errors } = await resolver.resolve('project.prs');

    expect(errors).toEqual([]);
    const skills = canonicalAst!.blocks.find(({ name }) => name === 'skills')!;
    const { properties } = blockBodyToContent(skills.body) as ObjectContent;
    const found = Object.entries(properties).map(([name, skill]) => [
      name,
      JSON.stringify(skill).match(/PHASE|OTHER/g) ?? [],
    ]);
    expect(Object.fromEntries(found)).toEqual(phases);
    expect(warn).toHaveBeenCalledTimes(browserWarnings);
  }
);
