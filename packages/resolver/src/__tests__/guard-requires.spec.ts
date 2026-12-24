import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CircularGuardRequiresError } from '@promptscript/core';
import { resolveGuardRequires } from '../index.js';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "guards" syntax: "1.6.0" }';

describe('guard requires in the resolver', () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  async function resolve(guards: string): ReturnType<Resolver['resolve']> {
    const root = mkdtempSync(join(tmpdir(), 'guards-'));
    directories.push(root);
    writeFileSync(join(root, 'project.prs'), `${META}\n@guards {\n${guards}\n}\n`);
    return new Resolver({ registryPath: root, localPath: root }).resolve(join(root, 'project.prs'));
  }

  it('adds the required guards, also in a block which has a text', async () => {
    const result = await resolve(
      '  """Text"""\n  a: { requires: ["b"] content: """A""" }\n  b: { content: """B""" }'
    );

    expect(result.errors).toEqual([]);
    expect(
      result.canonicalAst?.blocks.find((block) => block.name === 'guards')?.content
    ).toMatchObject({
      properties: { a: { __resolvedRequires: [{ name: 'b', content: 'B' }] } },
    });
  });

  it('refuses guards which require each other', async () => {
    await expect(resolve('  a: { requires: ["b"] }\n  b: { requires: ["a"] }')).rejects.toThrow(
      CircularGuardRequiresError
    );
  });

  it('keeps the export of the shared resolution', () => {
    expect(resolveGuardRequires).toBeTypeOf('function');
  });
});
