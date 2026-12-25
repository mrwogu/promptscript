import { describe, expect, it } from 'vitest';
import { skillDefinition } from '../skill-definition.js';
import type { Value } from '../types/index.js';

const text = (value: string, line: number): Value => ({
  type: 'TextContent',
  value,
  loc: { file: 'x.prs', line, column: 1 },
});

describe('skillDefinition', () => {
  it.each<[string, Value, Value]>([
    ['the order of fields', { a: '1', b: { c: '2', d: '3' } }, { b: { d: '3', c: '2' }, a: '1' }],
    ['the place of a text', { content: text('body', 1) }, { content: text('body', 9) }],
    ['the file of the definition', { __baseSource: '/a.prs' }, { __baseSource: '/b.prs' }],
    [
      'the place of a parameter definition',
      { params: [{ type: 'ParamDefinition', name: 'p', loc: { file: 'a', line: 1, column: 1 } }] },
      { params: [{ type: 'ParamDefinition', name: 'p', loc: { file: 'b', line: 9, column: 1 } }] },
    ],
    ['a file written with another separator', { references: ['r.md'] }, { references: ['r.md'] }],
  ])('does not depend on %s', (_name, first, second) => {
    expect(skillDefinition(first, 'one/x.prs')).toBe(
      skillDefinition(second, String.raw`one\x.prs`)
    );
  });

  it.each<[string, Value, Value]>([
    ['a field', { description: 'a' }, { description: 'b' }],
    ['a field named loc of a map', { params: { loc: 'a' } }, { params: { loc: 'b' } }],
    ['the output folder', { __outputDir: 'a' }, { __outputDir: 'b' }],
    ['the frontmatter', { __rawFrontmatter: 'a' }, { __rawFrontmatter: 'b' }],
    ['the history of @extend', { __layerTrace: [{ source: '@team/a.prs' }] }, {}],
    ['the history of a composition', { __composedFrom: [{ source: '@team/a.prs' }] }, {}],
    [
      'the recorded file of a reference',
      { references: ['r.md'], __referenceSources: { 'r.md': ['one/x.prs'] } },
      { references: ['r.md'], __referenceSources: { 'r.md': ['two/x.prs'] } },
    ],
    [
      'another file which lists a reference too',
      { references: ['r.md'], __referenceSources: { 'r.md': ['one/x.prs'] } },
      { references: ['r.md'], __referenceSources: { 'r.md': ['one/x.prs', 'two/x.prs'] } },
    ],
    [
      'the layer of the defining file',
      { __baseSource: '/r/@core/a.prs' },
      { __baseSource: '/a.prs' },
    ],
    ['a skill which is a text', 'a', 'b'],
  ])('depends on %s', (_name, first, second) => {
    expect(skillDefinition(first, 'x.prs')).not.toBe(skillDefinition(second, 'x.prs'));
  });

  it.each(['references', 'scripts'])('compares the files which %s name', (field) => {
    const skill = { [field]: ['./r.md'] };

    expect(skillDefinition(skill, 'one/x.prs')).toBe(skillDefinition(skill, 'one/y.prs'));
    expect(skillDefinition(skill, 'one/x.prs')).not.toBe(skillDefinition(skill, 'two/x.prs'));
  });

  it.each([
    ['r.md', 'x.prs'],
    ['/shared/r.md', 'one/x.prs'],
  ])('names the file of the reference %s, written in %s', (path, writtenIn) => {
    const definition = skillDefinition({ references: [path] }, writtenIn);

    expect(definition).toContain(JSON.stringify([[path]]));
  });
});
