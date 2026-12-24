import { describe, expect, it } from 'vitest';
import { applyOverride } from '../block-override.js';
import {
  blockBodyToContent,
  blockContentToBody,
  reconcileBlockBodyAtPath,
} from '../canonical-ast.js';
import { mergeMixedIntoSkillValue, mergeSkillFields } from '../skill-extend.js';
import type { ObjectContent, Program, Value } from '../types/index.js';
import { deepMerge, keepsText } from '../utils/merge.js';
import {
  assertEntryTexts,
  keepStringAtPath,
  mergeExtendFields,
  stepIntoValue,
} from '../value-fields.js';

const loc = { file: 'base.prs', line: 1, column: 1 };
const source = { file: 'project.prs', line: 9, column: 1 };
const text = (value: string) => ({ type: 'TextContent' as const, value, loc });
const mixed = (value: string | undefined, properties: Record<string, Value>) => ({
  type: 'MixedContent' as const,
  ...(value === undefined ? {} : { text: text(value) }),
  properties,
  loc,
});
const merge = (parent: unknown, child: unknown): unknown =>
  deepMerge<Record<string, unknown>>({ a: parent }, { a: child }, { childLoc: source })['a'];

describe('deepMerge with a text and fields', () => {
  it('should put fields next to a text, at the place of the extension', () => {
    expect(merge(text('T'), { b: '1' })).toEqual({ ...mixed('T', { b: '1' }), loc: source });
    const noPlace = deepMerge<Record<string, unknown>>({ a: text('T') }, { a: { b: '1' } });
    expect(noPlace['a']).toEqual(mixed('T', { b: '1' }));
  });

  it('should take a text block written as the value as the text', () => {
    const written = { value: text('U'), b: '1' };
    expect(merge(text('T'), written)).toMatchObject({ text: text('U'), properties: { b: '1' } });
  });

  it('should keep the fields of an object, and none of another node', () => {
    const object = { type: 'ObjectContent', properties: { b: '1' }, loc };
    const placeholder = { type: 'TemplateExpression', name: 'who', loc };
    expect(merge(object, mixed('U', { c: '2' }))).toEqual(mixed('U', { b: '1', c: '2' }));
    expect(merge(placeholder, mixed('U', { c: '2' }))).toEqual(mixed('U', { c: '2' }));
    expect(merge(['x'], mixed('U', { c: '2' }))).toEqual(mixed('U', { c: '2' }));
  });

  it('should merge into and from a value with both', () => {
    expect(merge(mixed('T', { b: '1' }), { c: '2' })).toEqual(mixed('T', { b: '1', c: '2' }));
    expect(merge(mixed('T', {}), text('U'))).toMatchObject({ text: { value: 'T\n\nU' } });
    expect(merge(mixed('T', { b: '1' }), mixed('U', { c: '2' }))).toMatchObject({
      text: { value: 'T\n\nU' },
      properties: { b: '1', c: '2' },
    });
    expect(merge({ b: '1' }, mixed('U', { c: '2' }))).toEqual(mixed('U', { b: '1', c: '2' }));
    expect(merge(text('T'), mixed(undefined, { c: '2' }))).toEqual(mixed('T', { c: '2' }));
    expect(merge('old', mixed(undefined, { c: '2' }))).toEqual(mixed(undefined, { c: '2' }));
  });

  it('should replace a text with another node', () => {
    const template = { type: 'TemplateExpression', name: 'n', loc: source };
    expect(merge(text('T'), template)).toEqual(template);
    expect(merge(mixed('T', {}), template)).toEqual(template);
  });
});

describe('stepIntoValue', () => {
  const step = (target: unknown, key: string) => stepIntoValue(target as Value, key, source);

  it('should take a type and a loc for fields of the author', () => {
    for (const key of ['type', 'loc']) {
      expect(step(text('T'), key).existing).toBeUndefined();
      expect(step(text('T'), key).write('x')).toEqual({
        ...mixed('T', { [key]: 'x' }),
        loc: source,
      });
      expect(step(mixed('T', {}), key).write('x')).toEqual(mixed('T', { [key]: 'x' }));
      expect(step({ type: 'TemplateExpression', name: 'who', loc }, key).write('x')).toEqual({
        [key]: 'x',
      });
    }
  });

  it('should take text for a field when the value has no text', () => {
    const { existing, write } = step(mixed(undefined, {}), 'text');
    expect(existing).toBeUndefined();
    expect(write('x')).toEqual(mixed(undefined, { text: 'x' }));
  });

  it.each([
    ['a text', text('T'), text('U')],
    ['a text with fields', mixed('T', { a: '1' }), { ...mixed('T', { a: '1' }), text: text('U') }],
  ])('should write only text into the text of %s', (_name, target, expected) => {
    const { existing, write } = step(target, 'text');
    const written = { ...text('U'), loc: source };

    expect(existing).toEqual(text('T'));
    expect(write(text('U') as unknown as Value)).toEqual(expected);
    expect(write('U')).toEqual('text' in expected ? { ...expected, text: written } : written);
    expect(() => write({ a: '1' })).toThrow('The step "text" is the text of the value');
  });

  it('should add a new field next to a text or in its place', () => {
    const { existing, write } = step(text('T'), 'a');
    expect(existing).toBeUndefined();
    expect(write('1')).toEqual({ ...mixed('T', { a: '1' }), loc: source });
    const replace = stepIntoValue(text('T') as unknown as Value, 'a', source, 'replace-text');
    expect(replace.write('1')).toEqual({ a: '1' });
  });

  it('should put a new field in the place of a placeholder', () => {
    const { existing, write } = step({ type: 'TemplateExpression', name: 'who', loc }, 'a');
    expect(existing).toBeUndefined();
    expect(write('1')).toEqual({ a: '1' });
  });

  it('should only find own fields of a map', () => {
    expect(step({ a: '1' }, 'constructor').existing).toBeUndefined();
    expect(step({ a: '1' }, 'a').write('2')).toEqual({ a: '2' });
  });
});

describe('the canonical body of a value with a text and fields', () => {
  const content = (value: Value): ObjectContent => ({
    type: 'ObjectContent',
    properties: { a: value },
    loc,
  });
  const base = content(mixed('T', { b: '1', c: '2' }) as unknown as Value);
  const canonicalBody = blockContentToBody(base);

  it('should have the new field at its place after an @override', () => {
    const block = { type: 'Block' as const, name: 'standards', content: base, canonicalBody, loc };
    const ast: Program = { type: 'Program', uses: [], extends: [], blocks: [block], loc };
    const value = { type: 'ScalarValueNode' as const, value: 'new', loc: source };
    const { blocks } = applyOverride(ast, {
      type: 'OverrideBlock',
      targetPath: 'standards.a.b',
      replacement: { type: 'ValueReplacement', value, loc: source },
      loc: source,
    });

    const expected = content(mixed('T', { b: 'new', c: '2' }) as unknown as Value);
    expect(blocks[0]!.content).toEqual(expected);
    expect(blockBodyToContent(blocks[0]!.canonicalBody!)).toEqual(expected);
    expect(JSON.stringify(blocks[0]!.canonicalBody)).toContain(JSON.stringify(value));
  });

  it('should have the new field at its place after an @extend', () => {
    const extension: ObjectContent = { type: 'ObjectContent', properties: { d: '3' }, loc: source };
    const merged = content(mixed('T', { b: { d: '3' }, c: '2' }) as unknown as Value);
    const path = ['a', 'b'];
    const body = reconcileBlockBodyAtPath(canonicalBody, undefined, base, extension, merged, path);

    expect(blockBodyToContent(body)).toEqual(merged);
    expect(JSON.stringify(body)).toContain(source.file);
  });
});

describe('mergeSkillFields', () => {
  it('should keep a text when the object has no fields', () => {
    const fields = { a: { b: text('T') as unknown as Value } };
    expect(mergeSkillFields(fields, { a: { b: {} } }, source)).toEqual(fields);
    expect(mergeSkillFields(fields, { a: { b: { c: '1' } } }, source)).toEqual({
      a: { b: { c: '1' } },
    });
  });
});

describe('mergeMixedIntoSkillValue', () => {
  it('should replace a text with an object, and keep the merged text', () => {
    const ext = mixed('D', { n: { type: 'x' } });
    const existing = { n: text('T') as unknown as Value, k: '1' };
    const merge = (without: unknown): Value => without as Value;

    expect(mergeMixedIntoSkillValue(existing, ext, merge)).toEqual(
      mixed('D', { n: { type: 'x' }, k: '1' })
    );
    expect(mergeMixedIntoSkillValue(undefined, ext, merge)).toEqual(ext);
  });
});

describe('mergeExtendFields', () => {
  const extend = (target: unknown, ext: Record<string, Value>, ...replaced: string[]): unknown =>
    mergeExtendFields(target as Record<string, Value>, ext, new Set(replaced), source);

  it('should merge a field, and replace a field with a mark', () => {
    const target = { a: { x: '1' }, b: { x: '1' } };
    const ext = { a: { y: '2' }, b: { y: '2' } };

    expect(extend(target, ext, 'b', 'c')).toEqual({ a: { x: '1', y: '2' }, b: { y: '2' } });
    expect(extend(target, { d: '3' }, 'd')).toEqual({ ...target, d: '3' });
  });

  it('should put fields in the place of a type name, and still write its own fields', () => {
    const type = { type: 'TypeExpression', kind: 'string', loc };

    expect(extend(type, { a: '1' }, 'a')).toEqual({ a: '1' });
    expect(merge(type, { a: '1' })).toEqual({ a: '1' });
    expect(extend(type, { kind: 'number' })).toEqual({ ...type, kind: 'number', loc: source });
    expect(merge(type, { type: 'TemplateExpression', name: 'who', loc })).toEqual({
      type: 'TemplateExpression',
      name: 'who',
      loc,
    });
  });

  it('should keep the text when fields are written into it', () => {
    expect(extend(text('T'), { a: '1', type: 'x' }, 'a', 'type')).toEqual({
      ...mixed('T', { a: '1', type: 'x' }),
      loc: source,
    });
    expect(extend(text('T'), { value: 'U' }, 'value')).toEqual({ ...text('U'), loc: source });
  });
});

describe('assertEntryTexts', () => {
  const block = (entry: Value) => ({
    type: 'ObjectContent' as const,
    properties: { e: entry },
    loc,
  });
  const check = (name: string, before: Value, after: Value) => () =>
    assertEntryTexts(name, block(before), block(after), source);

  it('should refuse fields in a text of an entry only', () => {
    expect(check('guards', { content: 'x' }, { content: { a: '1' } })).toThrow('can only be text');
    expect(check('standards', { content: 'x' }, { content: { a: '1' } })).not.toThrow();
    expect(check('guards', { content: 'x' }, { content: ['1'] })).not.toThrow();
    expect(check('guards', { content: { a: '1' } }, { content: { b: '1' } })).not.toThrow();
    expect(check('shortcuts', 'x', { content: { b: '1' } })).not.toThrow();
  });

  it('should refuse fields next to an entry which is a text', () => {
    const [before, after] = [text('T'), mixed('T', { a: '1' })] as unknown as [Value, Value];
    expect(check('shortcuts', before, after)).toThrow('The entry "e" in @shortcuts');
    expect(check('context', before, after)).not.toThrow();
    expect(check('shortcuts', before, { content: 'x' })).not.toThrow();
  });

  it('should refuse fields in the texts of the examples of a skill', () => {
    const examples = (one: Value): Value => ({ examples: { one } });
    const written = (input: unknown): Value => examples({ input: input as Value, output: 'o' });
    const message = 'The input of "one" in the examples of "e" can only be text';

    expect(check('skills', written('i'), written({ k: 'x' }))).toThrow(message);
    expect(check('skills', {}, written(mixed('T', { k: 'x' })))).toThrow(message);
    expect(check('skills', written('i'), written('new'))).not.toThrow();
    expect(check('skills', written({ a: '1' }), written({ a: '2' }))).not.toThrow();
    expect(check('agents', written('i'), written({ k: 'x' }))).not.toThrow();
  });

  it('should accept skills which are a text before or after', () => {
    const skills = { type: 'ObjectContent' as const, properties: { e: { prompt: 'p' } }, loc };
    expect(() => assertEntryTexts('skills', text('T'), skills, source)).not.toThrow();
    expect(() => assertEntryTexts('skills', skills, text('T'), source)).not.toThrow();
  });

  it('should refuse a new text with fields', () => {
    const block = { type: 'ObjectContent' as const, properties: {}, loc };
    const after = { ...block, properties: { e: { prompt: mixed('T', { k: 'x' }) as never } } };
    expect(() => assertEntryTexts('agents', block, after, source)).toThrow('The prompt of "e"');
  });

  const bodies = ['description', 'content', 'prompt'];
  const agent = [
    ...bodies,
    ...['model', 'specModel', 'permissionMode', 'memory'],
    ...['reasoningEffort', 'specReasoningEffort', 'sandboxMode'],
  ];
  const example = ['input', 'output', 'description'];
  const below = (prefix: string, names: string[]): string[] => names.map((name) => prefix + name);
  const command = below('e.', [...bodies, 'argumentHint', 'agent', 'model', 'allowedTools']);
  const texts: Array<[string, string[]]> = [
    ['agents', [...below('e.', agent), ...below('e.targets.claude.', agent)]],
    [
      'skills',
      [
        ...below('e.', [...bodies, 'argumentHint', 'agent', 'model']),
        ...below('e.examples.one.', example),
      ],
    ],
    ['shortcuts', command],
    ['commands', command],
    ['guards', below('e.', [...bodies, 'excludeAgent'])],
    ['workflows', below('e.', bodies)],
    ['examples', below('e.', example)],
    ['prompts', below('e.', ['description', 'system', 'user', 'owner', 'domain', 'risk'])],
  ];
  const lists = ['tools', 'disallowedTools', 'skills', 'mcpServers'];
  const textsOrObjects: Array<[string, string[]]> = [
    ['agents', [...below('e.', lists), ...below('e.targets.claude.', lists)]],
    [
      'context',
      [
        ...['techStack', 'tech-stack', 'languages', 'frameworks', 'runtime', 'architecture'],
        ...['techStack.frontend', 'tech-stack.frontend', 'monorepo'],
        ...['monorepo.tool', 'monorepo.packageManager', 'diagrams.tool'],
      ],
    ],
    [
      'standards',
      [
        ...below('git.', ['format', 'maxSubjectLength', 'reference']),
        ...below('diagrams.', ['format', 'example']),
        ...below('testing.', ['framework', 'coverage', 'pattern']),
        ...below('code.', ['languages', 'frameworks', 'testing']),
        ...below('documentation.', ['verifyBefore', 'verifyAfter', 'codeExamples']),
        'naming.files',
      ],
    ],
  ];
  const rows = (table: Array<[string, string[]]>): Array<[string, string]> =>
    table.flatMap(([name, paths]) => paths.map((path): [string, string] => [name, path]));
  /** The result of a change of the value at `path` of a block. */
  const change = (name: string, path: string, before: unknown, after: unknown) => () => {
    const at = (value: unknown) => {
      const properties = path
        .split('.')
        .reduceRight((inner, key) => ({ [key]: inner }), value) as Record<string, Value>;
      return { type: 'ObjectContent' as const, properties, loc };
    };
    assertEntryTexts(name, at(before), at(after), source);
  };

  it.each(rows(texts))('should refuse fields in the text of @%s %s', (name, path) => {
    const field = path.split('.').at(-1)!;
    const message = `The ${field} of "`;
    expect(change(name, path, text('T'), mixed('T', { a: '1' }))).toThrow(message);
    expect(change(name, path, text('T'), { a: '1' })).toThrow(message);
    expect(change(name, path, 'T', { a: '1' })).toThrow(message);
    expect(change(name, path, undefined, mixed('T', { a: '1' }))).toThrow(message);
    expect(change(name, path, 'T', 'U')).not.toThrow();
    expect(change(name, path, 'T', {})).not.toThrow();
  });

  it.each(rows(textsOrObjects))('should refuse fields next to the text of @%s %s', (name, path) => {
    const field = path.split('.').at(-1)!;
    const message = new RegExp(`^The "?${field}"? .*cannot be a text with fields.*"${field}!"`);
    expect(change(name, path, text('T'), mixed('T', { a: '1' }))).toThrow(message);
    expect(change(name, path, 'T', { a: '1' })).not.toThrow();
    expect(change(name, path, text('T'), text('U'))).not.toThrow();
  });

  it('should refuse to replace a skill which is a text', () => {
    const message = 'The entry "e" in @skills can only be text';
    expect(change('skills', 'e', text('T'), { a: '1' })).toThrow(message);
    expect(change('skills', 'e', text('T'), mixed('T', { a: '1' }))).toThrow(message);
    expect(change('skills', 'e', 'T', { a: '1' })).not.toThrow();
    expect(change('shortcuts', 'e', text('T'), { a: '1' })).not.toThrow();
  });

  it('should ignore a block without such fields', () => {
    const before = block({ content: text('T') });
    const after = block({ content: mixed('T', { a: '1' }) });
    expect(() => assertEntryTexts('identity', before, after, source)).not.toThrow();
  });

  it('should ignore a block which is no map', () => {
    const list = { type: 'ArrayContent' as const, elements: [], loc };
    expect(() => assertEntryTexts('guards', list, block('x'), source)).not.toThrow();
    expect(() => assertEntryTexts('guards', block({ content: 'x' }), list, source)).not.toThrow();
  });
});

describe('an object without fields', () => {
  it('should leave a text and a string as they are', () => {
    for (const before of ['T', text('T')]) {
      expect(keepsText(before, {})).toBe(true);
      expect(keepsText(before, { a: '1' })).toBe(false);
      expect(keepsText(before, mixed('U', {}))).toBe(false);
      expect(deepMerge({ x: before as Value }, { x: {} }, { childLoc: source })).toEqual({
        x: before,
      });
    }
  });

  it('should leave a placeholder in a skill as it is', () => {
    const template = { type: 'TemplateExpression', name: 'who', loc } as unknown as Value;
    expect(mergeSkillFields({ x: template }, { x: {} }, source)).toEqual({ x: template });
  });
});

describe('keepStringAtPath', () => {
  /** The value at `path` after a text was written there. */
  const at = (path: string, value: Value | undefined): ObjectContent => {
    const [name, ...rest] = path.split('.').reverse();
    const last: Record<string, Value> = value === undefined ? {} : { [name!]: value };
    const properties = rest.reduce<Record<string, Value>>((inner, key) => ({ [key]: inner }), last);
    return { type: 'ObjectContent', properties, loc };
  };
  const keep = (block: string, path: string, before: Value | undefined, after = text('T')) =>
    keepStringAtPath(block, path.split('.'), at(path, before), at(path, after));

  it.each([
    ['hooks', ['e', 'e.event', 'e.targets.claude.matcher']],
    ['mcpServers', ['e.url', 'e.env.TOKEN']],
    ['plugins', ['e.version', 'e.author.name']],
    ['agents', ['e', 'e.model', 'e.specModel', 'e.isolation', 'e.targets.claude.model']],
    ['skills', ['e.model', 'e.context', 'e.inputs.x.type', 'e.outputs.x.type', 'e.params.x.type']],
    ['shortcuts', ['e.mode', 'e.workflow', 'e.steps']],
    ['commands', ['e.mode', 'e.workflow', 'e.steps']],
    ['guards', ['activation', 'globs', 'glob', 'files']],
  ])('should write a string in @%s', (block, paths) => {
    for (const path of paths) {
      for (const before of [undefined, 'old', { a: '1' }]) {
        expect(keep(block, path, before)).toEqual(at(path, 'T'));
      }
    }
  });

  it.each([
    ['standards', 'a.y'],
    ['agents', 'e.content'],
    ['agents', 'e.targets.claude.content'],
    ['agents', 'e.tools'],
    ['skills', 'e.description'],
    ['skills', 'e.metadata.model'],
    ['shortcuts', 'e'],
    ['shortcuts', 'e.content'],
    ['guards', 'e'],
    ['guards', 'e.files'],
  ])('should keep a text in @%s %s', (block, path) => {
    expect(keep(block, path, undefined)).toEqual(at(path, text('T')));
  });

  it('should keep what is no new text', () => {
    expect(keep('agents', 'e.model', text('old'))).toEqual(at('e.model', text('T')));
    expect(keep('hooks', 'e.x', mixed('old', {}))).toEqual(at('e.x', text('T')));
    const empty = at('e.model', undefined);
    expect(keepStringAtPath('agents', ['e', 'model'], empty, empty)).toEqual(empty);
    const entry = at('e', 'x');
    expect(keepStringAtPath('agents', ['e', 'model'], entry, entry)).toEqual(entry);
  });

  it('should write a string next to the text of a value', () => {
    const block = (value: Value): ObjectContent => at('e.inputs.x', value);
    const before = block(mixed('D', {}));
    const after = block(mixed('D', { type: text('string') }));
    expect(keepStringAtPath('skills', ['e', 'inputs', 'x', 'type'], before, after)).toEqual(
      block(mixed('D', { type: 'string' }))
    );
  });
});
