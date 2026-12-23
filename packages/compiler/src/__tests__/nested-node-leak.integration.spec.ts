import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { Compiler } from '../compiler.js';

const directories: string[] = [];

afterAll(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});

const NODE = /(?:Text|Mixed|Object|Array)Content|\bloc\b["']?:|\boffset["']?:|\[object Object\]/;
const VERSIONS = ['simple', 'multifile', 'full'];
const TARGETS = Object.keys(BUILTIN_FORMATTERS);

/** Compile a project which extends a base, and check that no node reaches a file. */
async function compile(base: string, project: string, target: string): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), 'node-leak-'));
  directories.push(directory);
  const meta = '@meta { id: "p" syntax: "1.6.0" }\n\n@identity { """Dev.""" }\n';
  writeFileSync(join(directory, 'base.prs'), `${meta}${base}\n`);
  writeFileSync(
    join(directory, 'project.prs'),
    `@meta { id: "t" syntax: "1.6.0" }\n@inherit ./base\n${project}\n`
  );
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
    const path = block === 'agents' || block === 'skills' ? `${block}.a.y` : `${block}.a.y`;
    const key = body.slice(0, body.indexOf(':'));
    const extend = `@extend ${path.replace('.a.', `.${key}.`)} ${EXTENSION}`;

    await compile(`@${block} {\n  ${body}\n}`, extend, target);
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
