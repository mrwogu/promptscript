import { describe, expect, it } from 'vitest';
import {
  equalCopies,
  createBlockBody,
  createValueNode,
  resolveUseImport,
  interpolateAST,
  TEXT_PARTS,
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
  const files = equalCopies(skill as Value).flatMap(({ places }) => places.map(({ file }) => file));
  return files.length > 0 ? files : undefined;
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

  it('keeps the first one when the blocks have a text', () => {
    const withText = (program: Program): Program => ({
      ...program,
      blocks: program.blocks.map((block) =>
        block.name === 'skills'
          ? { ...block, content: { ...block.content, type: 'MixedContent' } as Block['content'] }
          : block
      ),
    });

    const merged = resolveUseImport(
      withText(skills('one.prs', { a: skill() })),
      use(),
      withText(skills('two.prs', { a: skill() }))
    );

    expect(definitionFiles(skillsOf(merged)['a']!)).toEqual(['two.prs']);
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

  it('keeps only one place of each other definition', () => {
    const value = (): Value => ({ description: 'd', content: 'x'.repeat(1000) });
    let merged = skills('0.prs', { a: value() });
    const sizes = [1, 2, 3, 4].map((index) => {
      merged = resolveUseImport(merged, use(), skills(`${index}.prs`, { a: value() }));
      return JSON.stringify(skillsOf(merged)['a']).length;
    });

    const [one = 0, two = 0, three = 0, four = 0] = sizes;
    expect(two - one).toBeLessThan(100);
    expect(four - three).toBe(two - one);
    expect(equalCopies(skillsOf(merged)['a'] as Value)).toEqual([
      { files: ['0.prs'], places: [1, 2, 3, 4].map((index) => at(`${index}.prs`)) },
    ]);
  });

  it('counts the SKILL.md of a definition as its file', () => {
    const value = (file: string): Value => ({ description: 'd', __baseSource: `${file}.md` });
    const first = skills('one.prs', { a: value('one') });
    const second = skills('two.prs', { a: value('one') });

    const merged = resolveUseImport(first, use(), second);

    expect(equalCopies(skillsOf(merged)['a'] as Value)).toEqual([
      { files: ['one.prs', 'one.md'], places: [at('two.prs')] },
    ]);
  });

  it('keeps the records of the phases of a skill', () => {
    const phase = { files: ['phase.prs'], places: [at('other.prs')] };
    const value = (): Value => ({
      description: 'd',
      __equalDefinitions: [phase] as unknown as Value,
    });

    const merged = resolveUseImport(
      skills('one.prs', { a: value() }),
      use(),
      skills('two.prs', { a: value() })
    );

    expect(equalCopies(skillsOf(merged)['a'] as Value)).toEqual([
      { files: ['one.prs'], places: [at('two.prs')] },
      phase,
    ]);
  });

  it('keeps the files which seal either of them', () => {
    const sealedIn = (file: string): Value => ({
      content: 'Text',
      sealed: ['content'],
      __sealedBy: [{ file, sealed: ['content'] }],
    });
    const target = skills('one.prs', { a: sealedIn('one.prs') });

    const once = resolveUseImport(target, use(), skills('two.prs', { a: sealedIn('two.prs') }));
    const twice = resolveUseImport(once, use(), skills('three.prs', { a: sealedIn('two.prs') }));

    const expected = ['one.prs', 'two.prs'].map((file) => ({ file, sealed: ['content'] }));
    expect(skillsOf(once)['a']!['__sealedBy']).toEqual(expected);
    expect(skillsOf(twice)['a']!['__sealedBy']).toEqual(expected);
  });

  it('records nothing when the same file is imported twice', () => {
    const target = skills('one.prs', { a: { content: 'Text', __baseSource: 'one.prs' } });
    const again = skills('one.prs', { a: { content: 'Text', __baseSource: 'one.prs' } });

    const merged = resolveUseImport(target, use(), again);

    expect(skillsOf(merged)['a']).toEqual({ content: 'Text', __baseSource: 'one.prs' });
  });

  it('leaves the places alone when parameters are filled', () => {
    const copies = [{ files: ['{{a}}.prs'], places: [at('{{a}}.prs')] }] as unknown as Value;
    const program = skills('one.prs', { a: { __equalDefinitions: copies } });

    const filled = interpolateAST(program, { params: new Map(), sourceFile: 'one.prs' });

    expect(skillsOf(filled)['a']!['__equalDefinitions']).toEqual(copies);
  });
});

describe.each([
  ['one.prs', 'two.prs'],
  ['two.prs', 'one.prs'],
])('the records of an equal skill, %s before %s', (first, second) => {
  const equal = (a: Value, b: Value): Record<string, unknown> =>
    skillsOf(resolveUseImport(skills(first, { a }), use(), skills(second, { a: b })))['a']!;

  const text = (file: string, parts?: string): Value => ({
    content: {
      type: 'TextContent',
      value: 'x',
      loc: parts ? { ...at(file), [TEXT_PARTS]: [{ text: 'x', loc: at(parts) }] } : at(file),
    },
  });

  it('lists the files of the parts of a joined text', () => {
    const merged = equal(text(first, 'part.prs'), text(second));

    expect(equalCopies(merged as Value)[0]!.files).toContain('part.prs');
  });

  it('keeps a place of each file of the other definition', () => {
    const merged = equal(text(first), text('base.prs'));

    expect(equalCopies(merged as Value)[0]!.places.map(({ file }) => file)).toEqual([
      second,
      'base.prs',
    ]);
  });

  it('keeps the phase records of both sides, one for each set of files', () => {
    const record = (file: string, other: string): Value =>
      [{ files: [file], places: [at(other)] }] as unknown as Value;

    const merged = equal(
      { __equalDefinitions: record('phase.prs', 'x.prs') },
      { __equalDefinitions: record('phase.prs', 'y.prs') }
    );
    const single = equal({}, { __equalDefinitions: record('other.prs', 'z.prs') });

    expect(equalCopies(merged as Value)).toContainEqual({
      files: ['phase.prs'],
      places: [at('x.prs'), at('y.prs')],
    });
    expect(equalCopies(single as Value)).toContainEqual({
      files: ['other.prs'],
      places: [at('z.prs')],
    });
  });

  const trace = (source: string, base: string): Value => ({
    __baseSource: base,
    __layerTrace: [{ source }],
  });

  it('keeps the histories of @extend of both sides, each with its definition', () => {
    expect(equal(trace('x', 'a'), trace('y', 'b'))['__layerTrace']).toEqual([
      { source: 'x', bases: ['a'] },
      { source: 'y', bases: ['b'] },
    ]);
    expect(equal({ __baseSource: 'a' }, trace('y', 'b'))['__layerTrace']).toEqual([
      { source: 'y', bases: ['b'] },
    ]);
  });

  it('gives a change which both sides hold the definitions of both', () => {
    const joined = equal(trace('x', 'a'), trace('x', 'b'));

    expect(joined['__layerTrace']).toEqual([{ source: 'x', bases: ['a', 'b'] }]);
    expect(joined['__definitionBases']).toEqual(['a', 'b']);
  });
});
