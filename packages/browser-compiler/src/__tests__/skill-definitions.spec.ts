import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

/** Projects with two skills of one name, shared with the Node resolver spec. */
interface Row {
  name: string;
  duplicate: boolean;
  files: Record<string, string>;
}

const PATH = '../../../resolver/src/__tests__/fixtures/skill-definitions.json';
const TABLE = JSON.parse(readFileSync(new URL(PATH, import.meta.url), 'utf8')) as Row[];

/** The skills of a resolved program, without places and records of the resolver. */
function writtenSkills(program: unknown): unknown {
  const { blocks = [] } = (program ?? {}) as { blocks?: { name: string; content: unknown }[] };
  const content = blocks.find(({ name }) => name === 'skills')?.content;
  return JSON.parse(
    JSON.stringify(content ?? null, (key, value: unknown) =>
      key === 'loc' || key.startsWith('__') ? undefined : value
    )
  );
}

/** The project without its last `@use`. */
function withOneDefinition(files: Record<string, string>): Record<string, string> {
  const project = files['project.prs']!;
  return { ...files, 'project.prs': project.slice(0, project.lastIndexOf('@use ')) };
}

async function resolveProject(files: Record<string, string>, syntax: string) {
  const fs = new VirtualFileSystem();
  for (const [name, text] of Object.entries(files)) fs.write(name, text.replace('SYNTAX', syntax));
  return new BrowserResolver({ fs }).resolve('project.prs');
}

describe.each(['1.4.0', '1.7.0'])(
  'two definitions of a skill in the browser, syntax %s',
  (syntax) => {
    it.each(TABLE)('$name: duplicate $duplicate', async ({ files, duplicate }) => {
      const { errors } = await resolveProject(files, syntax);

      expect(errors.map(({ message }) => message)).toEqual(
        duplicate ? [expect.stringContaining('Duplicate skill name(s) detected')] : []
      );
    });

    it.each(TABLE.filter(({ duplicate }) => !duplicate))(
      '$name: the skill of one definition',
      async ({ files }) => {
        const both = await resolveProject(files, syntax);
        const one = await resolveProject(withOneDefinition(files), syntax);

        expect(writtenSkills(both.ast)).toEqual(writtenSkills(one.ast));
      }
    );
  }
);
