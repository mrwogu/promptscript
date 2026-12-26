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
  if (content?.type !== 'ObjectContent') return {};
  return Object.fromEntries(
    Object.entries(content.properties).map(([name, skill]) => [
      name,
      [...JSON.stringify(skill).matchAll(/PHASE|OTHER/g)].map(([text]) => text),
    ])
  );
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
      const meta = `@meta { id: "t" syntax: "${syntax}" }\n`;
      await writeFile(join(root, 'project.prs'), meta + project);
      for (const [name, text] of Object.entries(TABLE.files)) {
        await writeFile(join(root, name), text.replace('SYNTAX', syntax));
      }
      const warn = vi.fn();
      const resolver = new Resolver({
        registryPath: root,
        projectRoot: root,
        localPath: root,
        logger: { ...noopLogger, warn },
      });

      const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));

      expect(errors).toEqual([]);
      expect(phasesOf(canonicalAst)).toEqual(phases);
      expect(warn).toHaveBeenCalledTimes(warnings);
    }
  );
});
