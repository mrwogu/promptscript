import { describe, expect, it } from 'vitest';
import {
  EQUAL_DEFINITIONS_KEY,
  createBlockBody,
  createValueNode,
  resolveUseImport,
  type Block,
  type Program,
  type UseDeclaration,
  type Value,
} from '../index.js';

const at = (file: string): Block['loc'] => ({ file, line: 1, column: 1, offset: 0 });

/** A program of one file with a `@skills` block, with or without its canonical body. */
function skills(file: string, properties: Record<string, Value>, withBody = true): Program {
  const loc = at(file);
  const block: Block = {
    type: 'Block',
    name: 'skills',
    content: { type: 'ObjectContent', properties, loc },
    ...(withBody
      ? {
          canonicalBody: createBlockBody(
            [
              { type: 'TextEntry' as const, text: 'intro', loc },
              ...Object.entries(properties).map(([name, value]) => ({
                type: 'FieldEntry' as const,
                name,
                value: createValueNode(value, loc),
                loc,
              })),
            ],
            loc
          ),
        }
      : {}),
    loc,
  };
  const context: Block = {
    type: 'Block',
    name: 'context',
    content: { type: 'ObjectContent', properties: {}, loc },
    loc,
  };
  return { type: 'Program', uses: [], blocks: [context, block], extends: [], loc };
}

function use(): UseDeclaration {
  const loc = at('project.prs');
  return {
    type: 'UseDeclaration',
    path: { type: 'PathReference', raw: './x', segments: ['x'], isRelative: true, loc },
    loc,
  };
}

function skillsOf(program: Program): Record<string, Record<string, unknown>> {
  const content = program.blocks.find(({ name }) => name === 'skills')!.content;
  return (content as { properties: Record<string, Record<string, unknown>> }).properties;
}

function definitionFiles(skill: Record<string, unknown>): string[] | undefined {
  const definitions = skill[EQUAL_DEFINITIONS_KEY] as { file: string }[] | undefined;
  return definitions?.map(({ file }) => file);
}

const skill = (): Value => ({ description: 'd' });

describe('two equal definitions of a skill', () => {
  it.each([true, false])('keeps the first one, with a canonical body: %s', (withBody) => {
    const target = skills('one.prs', { a: skill() }, withBody);
    const source = skills('two.prs', { a: skill(), b: skill() }, withBody);

    const merged = skillsOf(resolveUseImport(target, use(), source));

    expect(Object.keys(merged).sort((a, b) => a.localeCompare(b))).toEqual(['a', 'b']);
    expect(merged['a']).toEqual(expect.objectContaining({ description: 'd' }));
    expect(definitionFiles(merged['a']!)).toEqual(['two.prs']);
    expect(definitionFiles(merged['b']!)).toBeUndefined();
  });

  it('records each file once', () => {
    const first = resolveUseImport(
      skills('one.prs', { a: skill() }),
      use(),
      skills('two.prs', { a: skill() })
    );
    const again = resolveUseImport(first, use(), skills('two.prs', { a: skill() }));

    expect(definitionFiles(skillsOf(again)['a']!)).toEqual(['two.prs']);
  });

  it('keeps the records of an imported skill', () => {
    const imported = resolveUseImport(
      skills('two.prs', { a: skill() }),
      use(),
      skills('three.prs', { a: skill() })
    );

    const merged = resolveUseImport(skills('one.prs', { a: skill() }), use(), imported);

    expect(definitionFiles(skillsOf(merged)['a']!)).toEqual(['two.prs', 'three.prs']);
  });

  it('records nothing for one file', () => {
    const merged = resolveUseImport(
      skills('one.prs', { a: skill() }),
      use(),
      skills('one.prs', { a: skill() })
    );

    expect(definitionFiles(skillsOf(merged)['a']!)).toBeUndefined();
  });

  it('records nothing for a skill which is a text', () => {
    const merged = resolveUseImport(
      skills('one.prs', { a: 'text' }),
      use(),
      skills('two.prs', { a: 'text' })
    );

    expect(skillsOf(merged)['a']).toBe('text');
  });
});
