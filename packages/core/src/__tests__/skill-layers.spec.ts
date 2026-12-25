import { describe, expect, it } from 'vitest';
import {
  skillStrategy,
  stampSkillBaseSource,
  traceSkillProperty,
  withLayerTrace,
  type BlockContent,
  type ExtendBlock,
  type Program,
  type Value,
} from '../index.js';

const loc = { file: 'layer.prs', line: 1, column: 1, offset: 0 };
const text: Value = { type: 'TextContent', value: 't', loc };

const object = (properties: Record<string, Value>): BlockContent => ({
  type: 'ObjectContent',
  properties,
  loc,
});

function extend(content: BlockContent): ExtendBlock {
  return { type: 'ExtendBlock', targetPath: 'skills.a', content, loc };
}

function traceOf(content: BlockContent, name = 'a'): unknown {
  const skill = (content as { properties: Record<string, Record<string, unknown>> }).properties[
    name
  ];
  return skill?.['__layerTrace'];
}

describe('skill layer records', () => {
  it.each([
    ['content', 'replace', 'replaced'],
    ['references', 'append', 'appended'],
    ['params', 'merge', 'merged'],
    ['other', 'unknown', 'merged'],
  ])('names how an @extend changes %s', (property, strategy, action) => {
    expect(skillStrategy(property)).toEqual({ strategy, action });
  });

  it('adds entries after the ones a skill has', () => {
    const entry = { property: 'content', source: 'a', strategy: 'replace', action: 'replaced' };

    const once = withLayerTrace({}, [entry]);
    const twice = withLayerTrace(once, [entry]);

    expect(twice['__layerTrace']).toEqual([entry, entry]);
    expect(withLayerTrace(once, [])).toBe(once);
  });

  it.each([
    ['a text for the content', ['a', 'content'], extend(text as BlockContent), 'appended'],
    ['an object for the content', ['a', 'content'], extend(object({})), 'replaced'],
  ])('records %s', (_name, path, ext, action) => {
    const before = object({ a: { content: 'c' } });

    const traced = traceSkillProperty(before, object({ a: { content: 'd' } }), path, ext);

    expect(traceOf(traced)).toEqual([expect.objectContaining({ source: 'layer.prs', action })]);
  });

  it.each([
    ['a skill which the @extend creates', object({}), object({ a: { content: 'd' } })],
    ['a skill which is a text', object({ a: text }), object({ a: text })],
    ['a skill which is a string', object({ a: 'x' }), object({ a: 'y' })],
    ['a block which is a text', text as BlockContent, object({ a: {} })],
  ])('records nothing for %s', (_name, before, merged) => {
    const traced = traceSkillProperty(before, merged, ['a', 'content'], extend(object({})));

    expect(traced).toBe(merged);
  });

  it('records the file of each skill and drops a written reference record', () => {
    const program: Program = {
      type: 'Program',
      uses: [],
      extends: [],
      loc,
      blocks: [
        { type: 'Block', name: 'context', content: object({}), loc },
        {
          type: 'Block',
          name: 'skills',
          content: object({ a: { __referenceSources: {} }, b: 'x', c: text }),
          loc,
        },
      ],
    };

    const stamped = stampSkillBaseSource(program, 'file.prs');

    expect(stamped.blocks[1]!.content).toEqual(
      object({ a: { __baseSource: 'file.prs' }, b: 'x', c: text })
    );
  });

  it('keeps a program without skills', () => {
    const program: Program = { type: 'Program', uses: [], extends: [], blocks: [], loc };

    expect(stampSkillBaseSource(program, 'file.prs')).toBe(program);
  });
});
