import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import {
  TEXT_PARTS,
  type CanonicalProgram,
  type Program,
  type ValueNode,
} from '@promptscript/core';
import { discoverNativeContent } from '../auto-discovery.js';
import { Resolver } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const AGENT = '---\nname: a\nmodel: opus\ndescription: d\ntools: Read, Write\n---\nbody\n';
const COMMAND = '---\ndescription: e\nargument-hint: h\nallowed-tools: Grep\n---\nbody\n';
const META = '@meta { id: "t" syntax: "1.6.0" }\n';

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-markdown-places-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

/** The file and line of each placed string, by its value. */
function places(ast: Program | CanonicalProgram): Record<string, string> {
  const found: Record<string, string> = {};
  const collect = (node: ValueNode): void => {
    if (node.type === 'ObjectValueNode') node.fields.forEach((field) => collect(field.value));
    else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
    else if (node.type === 'ScalarValueNode') {
      const part = node.loc[TEXT_PARTS]?.[0];
      if (part) found[String(node.value)] = `${basename(part.loc.file)}:${part.loc.line}`;
    }
  };
  for (const block of ast.blocks) {
    for (const entry of 'body' in block
      ? block.body.entries
      : (block.canonicalBody?.entries ?? [])) {
      if (entry.type === 'FieldEntry') collect(entry.value);
    }
  }
  return found;
}

describe('the places of agent and command frontmatter values', () => {
  const expected = {
    opus: 'a.md:3',
    d: 'a.md:4',
    e: 'c.md:2',
    h: 'c.md:3',
    Grep: 'c.md:4',
    Read: 'a.md:5',
    Write: 'a.md:5',
  };

  it('should be in the files of the project', async () => {
    const root = project({
      'project.prs': META,
      '.promptscript/agents/a.md': AGENT,
      '.promptscript/commands/c.md': COMMAND,
    });
    const resolver = new Resolver({
      registryPath: root,
      projectRoot: root,
      localPath: join(root, '.promptscript'),
    });

    const result = await resolver.resolve(join(root, 'project.prs'));

    expect(places(result.canonicalAst!)).toMatchObject(expected);
  });

  it('should be in the files which discovery reads', async () => {
    const root = project({ 'a.md': AGENT, 'c.md': COMMAND });

    const ast = await discoverNativeContent(root);

    expect(places(ast!)).toMatchObject(expected);
  });
});
