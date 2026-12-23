import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { TEXT_PARTS, type TextPart, type ValueNode } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const META = '@meta { id: "t" syntax: "1.4.0" }\n';
const FRONTMATTER = [
  '---',
  'name: s',
  'description: "one\\ntwo"',
  'license: >',
  '  a',
  '',
  '  b',
  'metadata:',
  '  note: |',
  '    c',
  '    d',
  'inputs:',
  '  q:',
  '    type: string',
  '    description: e',
  'allowed-tools:',
  '  - Read',
  '---',
  'body',
  '',
].join('\n');

interface Placed {
  file: string;
  line: number;
  reshaped: boolean;
}

/** Where each string of the skill `s` is placed, by its value. */
async function placed(files: Record<string, string>): Promise<Record<string, Placed>> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-skill-lines-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  const resolver = new Resolver({
    registryPath: root,
    projectRoot: root,
    localPath: join(root, '.promptscript'),
  });
  const result = await resolver.resolve(join(root, 'project.prs'));

  const found: Record<string, Placed> = {};
  const collect = (node: ValueNode): void => {
    if (node.type === 'ObjectValueNode') node.fields.forEach((field) => collect(field.value));
    else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
    else if (node.type === 'ScalarValueNode') {
      const part = node.loc[TEXT_PARTS]?.[0];
      if (!part) return;
      found[String(node.value)] = {
        file: basename(part.loc.file),
        line: part.loc.line,
        reshaped: part.reshaped === true,
      };
    }
  };
  for (const block of result.ast!.blocks) {
    for (const entry of block.canonicalBody?.entries ?? []) {
      if (entry.type === 'FieldEntry') collect(entry.value);
    }
  }
  delete found[FRONTMATTER.split('---\n')[1]!.trimEnd()];
  return found;
}

const expected = (file: string): Record<string, Placed> => ({
  'one\ntwo': { file, line: 3, reshaped: true },
  'a\nb\n': { file, line: 5, reshaped: true },
  'c\nd\n': { file, line: 10, reshaped: false },
  e: { file, line: 15, reshaped: false },
  Read: { file, line: 17, reshaped: false },
});

describe('the lines of the strings of SKILL.md frontmatter', () => {
  it.each([
    [
      'a skill of the project',
      {
        'project.prs': `${META}@skills { s: {} }\n`,
        '.promptscript/skills/s/SKILL.md': FRONTMATTER,
      },
      'SKILL.md',
    ],
    [
      'a skill which discovery finds',
      { 'project.prs': META, '.promptscript/skills/s/SKILL.md': FRONTMATTER },
      'SKILL.md',
    ],
    [
      'a skill directory which @use loads',
      { 'project.prs': `${META}@use ./lib/s\n`, 'lib/s/SKILL.md': FRONTMATTER },
      'SKILL.md',
    ],
    [
      'a skill file which @use loads',
      { 'project.prs': `${META}@use ./lib/s.md\n`, 'lib/s.md': FRONTMATTER },
      's.md',
    ],
  ])('should be those of %s', async (_form, files, file) => {
    const found = await placed(files);

    expect(found).toMatchObject(expected(file));
  });
});

describe('the places of skill values which were filled or rewritten', () => {
  const skill = (...lines: string[]): string => ['---', 'name: s', ...lines, ''].join('\n');
  const PARAMS = ['params:', '  x: { type: string }'];

  /** The source of each replaced string of the skill, by the name of the field. */
  async function sources(prs: string, markdown: string): Promise<Record<string, string[]>> {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-skill-filled-'));
    directories.push(root);
    const directory = join(root, '.promptscript', 'skills', 's');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'SKILL.md'), markdown);
    writeFileSync(join(root, 'project.prs'), `${META}@skills { s: ${prs} }\n`);
    const resolver = new Resolver({
      registryPath: root,
      projectRoot: root,
      localPath: join(root, '.promptscript'),
    });
    const result = await resolver.resolve(join(root, 'project.prs'));
    const entry = result.ast!.blocks[0]!.canonicalBody!.entries[0] as { value: ValueNode };
    const found: Record<string, string[]> = {};
    if (entry.value.type !== 'ObjectValueNode') return found;
    for (const { name, value } of entry.value.fields) {
      const replaced = value.loc[TEXT_PARTS]?.filter((part) => part.from);
      if (replaced?.length) found[name] = replaced.map((part) => part.from!.part.text);
    }
    const content = result.ast!.blocks[0]!.content as {
      properties: { s: { content?: { loc: { [TEXT_PARTS]?: readonly TextPart[] } } } };
    };
    const body = content.properties.s.content?.loc[TEXT_PARTS]?.[0]?.from?.part.text;
    if (body) found['content'] = [body];
    return found;
  }

  it('should keep the text which skill arguments filled', async () => {
    const markdown = skill('description: "{{x}} d"', ...PARAMS, '---', '{{x}} b');

    const found = await sources('{ x: "v" }', markdown);

    expect(found).toMatchObject({ description: ['{{x}} d'], content: ['{{x}} b'] });
  });

  it('should trace a replaced description of raw frontmatter to the .prs file', async () => {
    const markdown = skill('description: d', '---', 'b');

    const found = await sources('{ description: "a\\nb" }', markdown);

    expect(found['__rawFrontmatter']).toEqual(['a\nb']);
  });
});
