import { afterAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { Compiler } from '../compiler.js';
import { createTempProject, removeTempProjects, sharedTempProject } from './temp-project.js';

afterAll(removeTempProjects);

const NODE = /(?:Text|Mixed|Object|Array)Content|\bloc\b["']?:|\boffset["']?:|\[object Object\]/;
const VERSIONS = ['simple', 'multifile', 'full'];
const TARGETS = Object.keys(BUILTIN_FORMATTERS);

/** Compile a project which extends a base, and check that no node reaches a file. */
async function compile(
  base: string,
  project: string,
  target: string,
  createProject = sharedTempProject
): Promise<string> {
  const identity = base.includes('@identity') ? '' : '@identity { """Dev.""" }\n';
  const meta = `@meta { id: "p" syntax: "1.6.0" }\n\n${identity}`;
  const directory = createProject({
    'base.prs': `${meta}${base}\n`,
    'project.prs': `@meta { id: "t" syntax: "1.6.0" }\n@inherit ./base\n${project}\n`,
  });
  const outputs: string[] = [];
  for (const version of VERSIONS) {
    const compiler = new Compiler({
      resolver: { registryPath: directory, projectRoot: directory, cache: false },
      formatters: [{ name: target, config: { version } }],
    });
    const result = await compiler.compile(join(directory, 'project.prs'));
    expect(result.errors).toEqual([]);
    for (const output of result.outputs.values()) {
      const at = `${target} ${version} ${output.path}`;
      expect(output.content, at).not.toMatch(NODE);
      // The header of a file can name the source, never where the project is
      expect(output.content, at).not.toContain(directory);
      outputs.push(output.content);
    }
  }
  return outputs.join('\n');
}

const EXTENSION = '{\n  """\n  TXT\n  """\n  z: "2"\n}';

/** The blocks which every target prints with all their fields. */
const PRINTED = new Set(['standards', 'context', 'knowledge', 'restrictions']);
const PROMPT_TARGETS = ['bundle', 'prompt-text'];

const BLOCKS: [string, string][] = [
  ['standards', 'a: { y: { z: "1" } }'],
  ['standards', 'git: { y: { z: "1" } }'],
  ['standards', 'config: { y: { z: "1" } }'],
  ['standards', 'documentation: { y: { z: "1" } }'],
  ['standards', 'diagrams: { y: { z: "1" } }'],
  ['standards', 'code: { y: { z: "1" } }'],
  ['context', 'a: { y: { z: "1" } }'],
  ['knowledge', 'a: { y: { z: "1" } }'],
  ['restrictions', 'a: { y: { z: "1" } }'],
  ['shortcuts', 'a: { y: { z: "1" } }'],
  ['params', 'a: { y: { z: "1" } }'],
  ['guards', 'a: { y: { z: "1" } }'],
  ['custom', 'a: { y: { z: "1" } }'],
  ['local', 'a: { y: { z: "1" } }'],
  ['agents', 'a: { description: "d" content: "c" y: { z: "1" } }'],
  ['skills', 'a: { description: "d" content: "c" y: { z: "1" } }'],
];

describe.each(TARGETS)('%s', (target) => {
  it.each(BLOCKS)('prints no node of a nested value of @%s { %s }', async (block, body) => {
    const key = body.slice(0, body.indexOf(':'));
    const extend = `@extend ${block}.${key}.y ${EXTENSION}`;

    const output = await compile(`@${block} {\n  ${body}\n}`, extend, target);

    // The prompt targets print only composed blocks, they have their own test below
    if (PRINTED.has(block) && key === 'a' && !PROMPT_TARGETS.includes(target)) {
      expect(output).toContain('TXT');
      expect(output).toContain('z: 2');
    }
  });

  it.each(['diagrams', 'git', 'config', 'documentation', 'code', 'naming', 'custom'])(
    'prints no node of a text block in @standards %s',
    async (key) => {
      await compile('', `@standards {\n  ${key}: """D1"""\n}`, target);
      await compile('', `@standards {\n  ${key}: { y: """D1""" }\n}`, target);
      await compile('', `@standards {\n  ${key}: ["""D1""", { y: """D2""" }]\n}`, target);
    }
  );
});

describe.each(['claude', 'github'])('%s', (target) => {
  it('prints the text and the field of an extended nested value', async () => {
    const output = await compile(
      '@standards {\n  a: { y: { z: "1" } }\n}',
      `@extend standards.a.y ${EXTENSION}`,
      target
    );

    expect(output).toMatch(/y: text: TXT, z: 2|y: z: 2, text: TXT/);
  });
});

/** A prompt which composes every block that a nested value can be in. */
describe.each(PROMPT_TARGETS)('%s', (target) => {
  const composed = async (block: string, createProject?: typeof createTempProject) => {
    const prompts = `@prompts {\n  reply: { description: "R" compose: [${block}] user: "Hi" }\n}`;
    const text = block === 'identity' ? '  """Dev."""\n' : '';
    const base = `@${block} {\n${text}  a: { y: { z: "1" } }\n}\n${prompts}`;
    return compile(base, `@extend ${block}.a.y ${EXTENSION}`, target, createProject);
  };

  it.each(['identity', 'context', 'standards', 'knowledge', 'restrictions'])(
    'prints the values of a nested node of a composed @%s',
    async (block) => {
      // Two project directories give the same files, the content hash included
      const output = await composed(block);

      expect(output).toMatch(/- y:\s*(?:\\n)?\s*- text: TXT\s*(?:\\n)?\s*- z: 2/);
      const again = await composed(block, createTempProject);
      // The preview page has the time of the compile in its header
      const undated = (text: string): string => text.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '');
      expect(undated(again)).toBe(undated(output));
      if (target === 'bundle') {
        const hash = /"contentHash": "[^"]+"/.exec(output)?.[0];
        expect(hash).toBeDefined();
        expect(again).toContain(hash);
      }
    }
  );
});
