import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ObjectContent } from '@promptscript/core';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const TABLE = '../../../resolver/src/__tests__/fixtures/skill-entries.txt';
const ROWS = readFileSync(new URL(TABLE, import.meta.url), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((row) => row.replaceAll('¶', '\n').split(' | '));

describe.each(['1.4.0', '1.6.0'])('dash entries of an @extend of a skill in %s', (syntax) => {
  it.each(ROWS)('adds them to `items` over %s with %s', async (base, body, items) => {
    const source = `@meta { id: "t" syntax: "${syntax}" }\n@skills {\n  y: { description: "Y" content: "c" ${base} }\n}\n@extend skills.y {\n${body}\n}\n`;
    const resolver = new BrowserResolver({ fs: new VirtualFileSystem({ 'project.prs': source }) });

    const { canonicalAst, errors } = await resolver.resolve('project.prs');

    expect(errors).toEqual([]);
    const skills = canonicalAst!.blocks.find((block) => block.name === 'skills')!
      .content as ObjectContent;
    const skill = JSON.stringify(skills.properties['y'], (key, field: unknown) =>
      key === 'loc' ? undefined : field
    );
    expect(JSON.parse(skill)).toHaveProperty('items', JSON.parse(String(items)));
  });
});
