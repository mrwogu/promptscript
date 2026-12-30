import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  blockBodyToContent,
  noopLogger,
  type CanonicalProgram,
  type ProvenanceTrace,
} from '@promptscript/core';
import { Resolver } from '../resolver.js';

/** A project with the texts of the phases in each skill, shared with the browser resolver spec. */
interface Row {
  syntax: string;
  project: string;
  phases: Record<string, string[]>;
  warnings: number;
  /** The operations in the history, by path. */
  history?: Record<string, string[]>;
}

/** A project which can not be resolved, with a part of its error. */
type Rejected = Pick<Row, 'syntax' | 'project'> & { error: string };

const TABLE = JSON.parse(
  readFileSync(new URL('./fixtures/inline-use-skills.json', import.meta.url), 'utf8')
) as { files: Record<string, string>; cases: Row[]; rejected: Rejected[] };

/** The texts of the phases in each skill. */
function phasesOf(ast: CanonicalProgram | null): Record<string, string[]> {
  const skills = (ast?.blocks ?? [])
    .filter(({ name }) => name === 'skills')
    .map(({ body }) => blockBodyToContent(body))
    .flatMap((content) => ('properties' in content ? Object.entries(content.properties) : []));
  return Object.fromEntries(
    skills.map(([name, skill]) => [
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

/** The operations in the history of each path. */
function historyOf(trace: ProvenanceTrace, paths: string[]): Record<string, string[]> {
  const entries = trace.entries.filter(({ path }) => paths.includes(path));
  return Object.fromEntries(
    entries.map(({ path, history }) => [path, history.map(({ operation }) => operation)])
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
    async ({ syntax, project, phases, warnings, history = {} }) => {
      const warn = vi.fn();

      const { canonicalAst, errors, provenance } = await resolveProject(syntax, project, warn);

      expect(errors).toEqual([]);
      expect(phasesOf(canonicalAst)).toEqual(phases);
      expect(textOf(canonicalAst)).toBe(project.includes('Intro') ? 'Intro' : undefined);
      expect(warn).toHaveBeenCalledTimes(warnings);
      expect(historyOf(provenance, Object.keys(history))).toEqual(history);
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

  it.each(TABLE.rejected)('should be an error: $project', async ({ syntax, project, error }) => {
    const { errors } = await resolveProject(syntax, project);

    expect(errors.map(({ message }) => message)).toEqual([expect.stringContaining(error)]);
  });
});
