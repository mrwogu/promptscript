import { describe, expect, it, vi } from 'vitest';
import { createValueNode, normalizeProgram } from '../canonical-ast.js';
import { collectExtensionEvents } from '../extension-provenance.js';
import { normalizeProvenanceFiles } from '../provenance-files.js';
import { ProvenanceHistory, type ChangedBlocks } from '../provenance-history.js';
import { collectProvenance } from '../provenance.js';
import type {
  Block,
  BlockContent,
  BlockEntry,
  ExtendBlock,
  Program,
  ProgramOperation,
  ProvenanceEntry,
  ProvenanceEvent,
  ProvenanceTrace,
  Value,
} from '../types/index.js';
import { at, block, fieldOf, frozen, listOf, textOf, type Item } from './provenance-blocks.js';

const program = (blocks: Block[]): Program => ({
  type: 'Program',
  blocks,
  uses: [],
  extends: [],
  loc: at(1),
});

const event = (
  path: string,
  line: number,
  rest: Partial<ProvenanceEvent> = {}
): ProvenanceEvent => ({
  path,
  operation: 'extend',
  action: 'replaced',
  strategy: 'replace',
  target: 's',
  source: at(line),
  ...rest,
});

const steps = ({ entries }: ProvenanceTrace, path: string): string[] | undefined =>
  entries
    .find((entry) => entry.path === path)
    ?.history.map(({ operation, action, source, removed }) =>
      [`${operation} ${action} ${source.line}`, ...(removed ? [removed.path] : [])].join(' ')
    );

const lineOf = ({ entries }: ProvenanceTrace, path: string): number | undefined =>
  entries.find((entry) => entry.path === path)?.source.line;

const statement = (type: ProgramOperation['type'], line: number): ProgramOperation =>
  ({ type, loc: at(line), extension: { body: { entries: [] } } }) as unknown as ProgramOperation;

const blockStatement = ({ name, canonicalBody: body, loc }: Block): ProgramOperation =>
  ({ type: 'BlockOperation', block: { name, body, loc } }) as unknown as ProgramOperation;

/** The trace of a file with these blocks. The histories share its steps, so nothing may write to it. */
const traceOf = (blocks: Block[]): ProvenanceTrace =>
  frozen(collectProvenance(program(blocks), { entry: 'imported.prs' }));

const USE = { operation: 'use' as const, source: at(4) };

describe('ProvenanceHistory', () => {
  it('moves the steps of an item and names what a statement took away', () => {
    const events: ProvenanceEvent[] = [];
    const history = new ProvenanceHistory(events);
    const own = block([fieldOf('f', ['a', 'b'], 2)]);
    const cut = block([fieldOf('f', ['b'], 6)]);
    history.follow({ before: [], after: [own] }, blockStatement(own));
    events.push(event('s.f', 6));
    history.follow({ before: [own], after: [cut] }, statement('ExtendOperation', 5));

    const { provenance } = history.collect(program([cut]), 'p.prs', 'p.prs');

    expect(steps(provenance, 's.f')).toEqual([
      'declaration selected 2',
      'extend replaced 6',
      'extend removed 6 s.f[0]',
    ]);
    expect(provenance.entries.find(({ path }) => path === 's.f')!.history.at(-1)).toMatchObject({
      strategy: 'replace',
      target: 's',
      removed: { path: 's.f[0]', source: at(2) },
    });
  });

  it('gives each import only the values which it brought', () => {
    const history = new ProvenanceHistory([]);
    const [first, second] = [block(listOf([['a', 2]])), block(listOf([['b', 3]]), 't')];
    const imported = traceOf([first, second]);
    history.addImport({ provenance: imported }, { ...USE, alias: 'one' });
    history.mergeImport([first], { before: [], after: [first] }, () => false);
    history.addImport({ provenance: imported }, { ...USE, alias: 'two' });
    history.mergeImport([second], { before: [first], after: [first, second] }, () => false);

    const { provenance, contributions } = history.collect(program([first, second]), 'p.prs');

    const aliases = ({ entries }: ProvenanceTrace, name: string): unknown[] =>
      entries
        .find(({ path }) => path === name)!
        .history.filter(({ operation }) => operation === 'use')
        .map(({ alias }) => alias);
    expect([aliases(provenance, 's[0]'), aliases(provenance, 't[0]')]).toEqual([['one'], ['two']]);
    // The contributions stay what 2.0 recorded, as the bundles have them
    expect(aliases(contributions, 't[0]')).toEqual(['one', 'two']);
  });

  it('puts the alias of an import before the names of its agents', () => {
    const history = new ProvenanceHistory([]);
    const agents = (name: string, line: number): BlockEntry => fieldOf(name, { model: 'm' }, line);
    const own = block([agents('a', 2)], 'agents');
    const imported = block([textOf('t', 8), agents('a', 9)], 'agents');
    const after = block([textOf('t', 8), agents('a', 2), agents('team.a', 9)], 'agents');
    history.addImport({ provenance: traceOf([imported]) }, { ...USE, alias: 'team' });
    history.mergeImport([imported], { before: [own], after: [after] }, () => true);

    const { provenance } = history.collect(program([after]), 'p.prs');

    for (const [path, expected] of [
      ['agents.a.model', ['declaration selected 2']],
      ['agents.team.a.model', ['use selected 4', 'declaration selected 9']],
      ['agents.text[0]', ['use selected 4', 'declaration selected 8']],
    ] as const) {
      expect(steps(provenance, path)).toEqual(expected);
    }
  });

  it.each([
    ['team', 'agents.a.tools', 'agents.team.a.tools'],
    ['team', 'agents.core.a.tools', 'agents.team.core.a.tools'],
    ['team', 'agents.text[0]', 'agents.text[0]'],
    ['team', 'standards.a', 'standards.a'],
    [undefined, 'agents.a.tools', 'agents.a.tools'],
  ])('names a value taken away under the alias %s: %s', (alias, removed, expected) => {
    const history = new ProvenanceHistory([]);
    const imported = block([fieldOf('a', { model: 'm' }, 9)], 'agents');
    const after = block([fieldOf(alias ? `${alias}.a` : 'a', { model: 'm' }, 9)], 'agents');
    const trace = traceOf([imported]);
    const taken = frozen<ProvenanceTrace>({
      ...trace,
      entries: trace.entries.map((entry) => ({
        ...entry,
        history: [
          ...entry.history,
          {
            operation: 'override',
            action: 'removed',
            source: at(3),
            chain: [],
            removed: { path: removed, source: at(2) },
          },
        ],
      })),
    });
    history.addImport({ provenance: taken }, { ...USE, ...(alias ? { alias } : {}) });
    history.mergeImport([imported], { before: [], after: [after] }, () => true);

    const { provenance } = history.collect(program([after]), 'p.prs');

    const path = alias ? `agents.${alias}.a.model` : 'agents.a.model';
    expect(steps(provenance, path)).toContain(`override removed 3 ${expected}`);
    expect(taken.entries[0]?.history.at(-1)?.removed?.path).toBe(removed);
  });

  it('leaves out a skill which the import does not have', () => {
    const history = new ProvenanceHistory([]);
    const skills = (names: string[]): Block =>
      block(
        names.map((name) => fieldOf(name, { content: name }, 2)),
        'skills'
      );
    history.addImport({ provenance: traceOf([skills(['x', 'y'])]) }, USE);
    history.mergeImport([skills(['x'])], { before: [], after: [skills(['x', 'y'])] }, () => false);

    const { provenance } = history.collect(program([skills(['x', 'y'])]), 'p.prs');

    expect(steps(provenance, 'skills.x')).toEqual(['use selected 4', 'declaration selected 2']);
    expect(steps(provenance, 'skills.y')).toEqual(['declaration selected 2']);
    expect(steps(provenance, 'skills')).toEqual(['use selected 4', 'declaration selected 1']);
  });

  it('has the place of an @override, until another value takes the path', () => {
    const events: ProvenanceEvent[] = [];
    const history = new ProvenanceHistory(events);
    const own = block([fieldOf('f', 'old', 2)]);
    // The AST keeps the place of the field
    const overridden = block([fieldOf('f', 'new', 2)]);
    history.follow({ before: [], after: [own] }, blockStatement(own));
    events.push(event('s.f', 5, { operation: 'override', target: 's.f' }));
    history.follow({ before: [own], after: [overridden] }, statement('OverrideOperation', 5));

    const after = history.collect(program([overridden]), 'p.prs');
    history.follow({ before: [overridden], after: [own] }, statement('UseOperation', 7));
    const back = history.collect(program([own]), 'p.prs');

    expect(lineOf(after.provenance, 's.f')).toBe(5);
    expect(steps(after.provenance, 's.f')).toEqual([
      'declaration selected 2',
      'override replaced 5',
    ]);
    expect(lineOf(after.contributions, 's.f')).toBe(2);
    expect(lineOf(back.provenance, 's.f')).toBe(2);
  });

  it('has the place of the block which replaces a value, up to syntax 1.5', () => {
    const history = new ProvenanceHistory([]);
    const [before, after] = [[block([fieldOf('f', ['a'], 2)])], [block([fieldOf('f', 'x', 7)])]];
    history.followBlocks({ before, after });
    history.declare(normalizeProgram(program(after)).blocks, after);

    const { provenance } = history.collect(program(after), 'p.prs');

    expect(steps(provenance, 's.f')).toEqual([
      'declaration selected 7',
      'declaration removed 7 s.f[0]',
    ]);
  });

  it('gives an appended text the step, not the first one', () => {
    const events: ProvenanceEvent[] = [];
    const history = new ProvenanceHistory(events);
    const [one, both] = [block([textOf('a', 2)]), block([textOf('a', 2), textOf('b', 5)])];
    history.follow({ before: [], after: [one] }, blockStatement(one));
    events.push(event('s.text[0]', 5), event('s.text[0]', 8));
    history.follow({ before: [one], after: [both] }, statement('ExtendOperation', 5));

    const { provenance } = history.collect(program([both]), 'p.prs');

    expect(steps(provenance, 's.text[1]')).toEqual(['declaration selected 5', 'extend replaced 5']);
    // A step of which the text is not there stays where it was recorded
    expect(steps(provenance, 's.text[0]')).toEqual(['declaration selected 2', 'extend replaced 8']);
  });

  it('finds a field which a merge put next to a text', () => {
    const events: ProvenanceEvent[] = [];
    const history = new ProvenanceHistory(events);
    const before = block([fieldOf('f', 'text', 2)]);
    const list = fieldOf('list', ['a'], 5) as BlockEntry & { type: 'FieldEntry' };
    const properties = createValueNode({}, at(5));
    const field = { type: 'ObjectFieldNode' as const, name: 'list', value: list.value, loc: at(5) };
    const nested = { ...properties, fields: [field] } as typeof properties;
    const after = block([
      {
        type: 'FieldEntry',
        name: 'f',
        value: {
          ...properties,
          fields: [{ ...field, name: 'properties', value: nested, loc: at(4) }],
        } as typeof properties,
        loc: at(2),
      },
    ]);
    history.follow({ before: [], after: [before] }, blockStatement(before));
    events.push(event('s.f.list', 5), event('s.gone', 9));
    history.follow({ before: [before], after: [after] }, statement('ExtendOperation', 4));

    const { provenance } = history.collect(program([after]), 'p.prs');

    expect(steps(provenance, 's.f.properties.list')).toContain('extend replaced 5');
  });

  it('names the file of a skill for the fields which came from it', () => {
    const history = new ProvenanceHistory([]);
    const file = at(6, 'SKILL.md');
    const skill = createValueNode({ name: 's', content: 'BODY', __data: 'x' }, at(2));
    if (skill.type !== 'ObjectValueNode') throw new Error('not a map');
    const fields = skill.fields.map((field) =>
      field.name === 'name' ? field : { ...field, value: { ...field.value, loc: file } }
    );
    const skills = block(
      [
        { type: 'FieldEntry', name: 's', value: { ...skill, fields }, loc: at(2) },
        fieldOf('plain', 'text', 3),
      ],
      'skills'
    );
    history.followNativeSkills([skills]);
    history.followNativeSkills([]);

    const { provenance } = history.collect(program([skills]), 'p.prs');

    expect(steps(provenance, 'skills.s.content')).toEqual([
      'declaration selected 6',
      'declaration replaced 6',
    ]);
    expect(steps(provenance, 'skills.s.name')).toEqual(['declaration selected 2']);
  });

  it('corrects the place of an item which has the one of another item', () => {
    const events: ProvenanceEvent[] = [];
    const history = new ProvenanceHistory(events);
    const itemOf = (value: Value, valueLine: number, line = valueLine): BlockEntry => ({
      type: 'ListEntry',
      value: createValueNode(value, at(valueLine)),
      loc: at(line),
    });
    const before = block([itemOf('a', 2), itemOf({ q: 'b' }, 3)]);
    // A merge by index: the new text has the place of `a`, and the map the place of `a` too
    const after = block([itemOf('new', 2), itemOf({ q: 'b' }, 2)]);
    const extension = {
      type: 'ExtendOperation',
      loc: at(5),
      extension: {
        body: {
          entries: [
            fieldOf('f', [{ k: ['new'] }], 6),
            { type: 'TextEntry', text: 'x', loc: at(7) },
          ],
        },
      },
    } as unknown as ProgramOperation;
    history.follow({ before: [], after: [before] }, blockStatement(before));
    events.push(event('s', 5, { action: 'merged' }));
    history.follow({ before: [before], after: [after] }, extension);
    const { provenance } = history.collect(program([after]), 'p.prs');

    expect(lineOf(provenance, 's[0]')).toBe(6);
    expect(steps(provenance, 's[0]')).toEqual(['declaration selected 6', 'extend merged 6']);
    expect([lineOf(provenance, 's[1]'), lineOf(provenance, 's[1].q')]).toEqual([3, 3]);
    // The next statement moves the corrected items
    const moved = block([itemOf('first', 8), itemOf('new', 2), itemOf({ q: 'b' }, 2)]);
    history.followExtension({ before: [after], after: [moved] }, at(8), {
      ...moved.canonicalBody!,
      entries: [...moved.canonicalBody!.entries, textOf('no value', 8)],
    });
    const next = history.collect(program([moved]), 'p.prs').provenance;
    expect([0, 1, 2].map((index) => lineOf(next, `s[${index}]`))).toEqual([8, 6, 3]);
    // And a statement which takes them away ends it
    history.followExtension({ before: [moved], after: [block([])] }, at(9));
    expect(steps(history.collect(program([block([])]), 'p.prs').provenance, 's')).toContain(
      'extend removed 9 s[1]'
    );
  });

  it('leaves an item alone when the statement does not have its text', () => {
    const history = new ProvenanceHistory([]);
    const [before, after] = [block(listOf([['a', 2]])), block(listOf([['computed', 2]]))];
    history.follow({ before: [before], after: [after] }, statement('ExtendOperation', 5));

    expect(lineOf(history.collect(program([after]), 'p.prs').provenance, 's[0]')).toBe(2);
  });

  it('has the step of an import and of its statement for the same blocks', () => {
    const history = new ProvenanceHistory([]);
    const [own, imported] = [block([fieldOf('f', ['a'], 2)]), block([fieldOf('f', 'x', 9)])];
    const blocks = { before: [own], after: [imported] };
    history.follow({ before: [], after: [own] }, blockStatement(own));
    history.addImport({ provenance: traceOf([imported]) }, USE);
    history.mergeImport([imported], blocks, () => false);
    history.follow(blocks, statement('UseOperation', 4));

    expect(steps(history.collect(program([imported]), 'p.prs').provenance, 's.f')).toEqual([
      'use selected 4',
      'declaration selected 9',
      'use removed 4 s.f[0]',
    ]);
  });

  it.each([
    [
      'of the import when it is the one which is used',
      true,
      9,
      ['use selected 4', 'declaration selected 9'],
    ],
    [
      'of the file when the import does not replace it',
      false,
      2,
      ['use selected 4', 'declaration selected 9', 'declaration selected 2'],
    ],
  ])('has the place of an equal value %s', (_, isReplaced, line, expected) => {
    const history = new ProvenanceHistory([]);
    const fields = (at: number): Block =>
      block([fieldOf('f', 'x', at), fieldOf('m', { k: 1 }, at), fieldOf('l', ['x'], at)]);
    // The AST keeps the place of the file
    const [own, imported, after] = [fields(2), fields(9), fields(2)];
    history.addImport({ provenance: traceOf([imported]) }, USE);
    history.mergeImport([imported], { before: [own], after: [after] }, () => isReplaced);

    const { provenance, contributions } = history.collect(program([after]), 'p.prs');

    for (const path of ['s.f', 's.m', 's.m.k']) {
      expect(lineOf(provenance, path)).toBe(line);
      expect(steps(provenance, path)).toEqual(expected);
      expect(lineOf(contributions, path)).toBe(2);
    }
    // Both lists are used
    expect([lineOf(provenance, 's.l'), lineOf(provenance, 's.l[0]')]).toEqual([2, 2]);
  });

  it('drops the steps of an imported value which is gone, and keeps other blocks', () => {
    const events: ProvenanceEvent[] = [];
    const history = new ProvenanceHistory(events);
    const [full, other] = [block([fieldOf('f', ['a'], 9)]), block([fieldOf('g', 'x', 8)], 't')];
    history.addImport({ provenance: traceOf([full, other]) }, USE);
    history.mergeImport([full, other], { before: [], after: [full, other] }, () => false);
    const overridden = block([fieldOf('g', 'y', 8)], 't');
    events.push(
      event('t.g', 5, { operation: 'override', target: 't.g' }),
      event('t.missing', 5, { operation: 'override', target: 't.missing' })
    );
    history.follow(
      { before: [full, other], after: [full, overridden] },
      statement('OverrideOperation', 5)
    );
    // Only the first block changes here, so the place of the other one stays corrected
    const changed = block([fieldOf('f', ['b'], 6)]);
    events.push(event('s.f', 6), event('t.g', 7, { operation: 'compose', action: 'composed' }));
    history.follow(
      { before: [full, overridden], after: [changed, overridden] },
      statement('ExtendOperation', 6)
    );
    // A step from another file has no place in this one, so it stays behind the one before it
    events.push(event('t.g', 1, { source: at(1, 'SKILL.md') }));

    const { provenance } = history.collect(program([changed, overridden]), 'p.prs', 'p.prs');

    expect(steps(provenance, 's.f[0]')).toEqual(['declaration selected 6']);
    expect(lineOf(provenance, 't.g')).toBe(5);
    expect(steps(provenance, 't.g')).toEqual([
      'use selected 4',
      'declaration selected 8',
      'override replaced 5',
      'compose composed 7',
      'extend replaced 1',
    ]);
  });

  describe('with the same file imported two times', () => {
    const old = block([fieldOf('f', 'old', 2)]);
    // The AST keeps the place of the field, the @override of the other file is at line 9
    const changed = block([fieldOf('f', 'new', 2)]);
    const contributions = traceOf([changed]);
    const provenance: ProvenanceTrace = {
      ...contributions,
      entries: contributions.entries.map((entry) =>
        entry.path === 's.f' ? { ...entry, source: at(9) } : entry
      ),
    };
    const importInto = (
      history: ProvenanceHistory,
      isNew: boolean,
      blocks: ChangedBlocks
    ): void => {
      const [value, trace] = isNew
        ? [changed, { provenance, contributions }]
        : [old, { provenance: traceOf([old]) }];
      history.addImport(trace, USE);
      history.mergeImport([value], blocks, () => false);
      history.follow(blocks, statement('UseOperation', 4));
    };
    const line = (history: ProvenanceHistory, value: Block): number | undefined =>
      lineOf(history.collect(program([value]), 'p.prs').provenance, 's.f');

    it.each([
      ['the changed value comes later and is left', false, changed, 9],
      ['the changed value comes later and is dropped', false, old, 2],
      ['the changed value comes first and is left', true, changed, 9],
      ['the changed value comes first and is replaced', true, old, 2],
    ])('has the right place when %s', (_, isChangedFirst, left, expected) => {
      const history = new ProvenanceHistory([]);
      const first = isChangedFirst ? changed : old;
      importInto(history, isChangedFirst, { before: [], after: [first] });
      importInto(history, !isChangedFirst, { before: [first], after: [{ ...left }] });

      expect(line(history, left)).toBe(expected);
    });

    it('names the right place when a statement takes the value away', () => {
      const history = new ProvenanceHistory([]);
      const empty = block([]);
      importInto(history, true, { before: [], after: [changed] });
      history.follow({ before: [changed], after: [empty] }, statement('OverrideOperation', 5));

      const { entries } = history.collect(program([empty]), 'p.prs').provenance;

      expect(entries[0]!.history.at(-1)!.removed).toEqual({ path: 's.f', source: at(9) });
    });
  });

  it('reads a block as often for a long list as for a short one', () => {
    const readsFor = (count: number): number => {
      const items = Array.from({ length: count }, (_, index): Item => [`i${index}`, index + 2]);
      // The first item is gone, and a merge gave the others the places by their index
      const cut = block(listOf(items.slice(1).map(([value], index) => [value, index + 2])));
      const before = block(listOf(items));
      const read = vi.fn(() => before.canonicalBody);
      const counted = Object.defineProperty({ ...before }, 'canonicalBody', { get: read });
      const history = new ProvenanceHistory([]);
      history.follow({ before: [counted], after: [cut] }, statement('ExtendOperation', 99));
      const { provenance } = history.collect(program([cut]), 'p.prs');
      expect(lineOf(provenance, 's[0]')).toBe(3);
      expect(lineOf(provenance, `s[${count - 2}]`)).toBe(count + 1);
      return read.mock.calls.length;
    };

    expect(readsFor(60)).toBe(readsFor(6));
  });

  it('has the steps in the order of the statements only for a file which has one', () => {
    const run = (orderedFile?: string): string[] | undefined => {
      const history = new ProvenanceHistory([]);
      const own = { ...block(listOf([['a', 3]])), loc: at(2) };
      const imported = block(listOf([['b', 9]]));
      const both = block(
        listOf([
          ['a', 3],
          ['b', 9],
        ])
      );
      history.follow({ before: [], after: [own] }, blockStatement(own));
      history.addImport({ provenance: traceOf([imported]) }, USE);
      history.mergeImport([imported], { before: [own], after: [both] }, () => false);
      const place = { ...both, loc: at(2) };
      return steps(history.collect(program([place]), 'p.prs', orderedFile).provenance, 's');
    };

    expect(run('p.prs')).toEqual([
      'declaration selected 2',
      'use selected 4',
      'declaration selected 1',
    ]);
    expect(run()).toEqual(['use selected 4', 'declaration selected 1', 'declaration selected 2']);
  });
});

describe('collectExtensionEvents', () => {
  const extend = (
    targetPath: string,
    value: Block,
    rest: Partial<ExtendBlock> = {}
  ): ExtendBlock => ({
    type: 'ExtendBlock',
    targetPath,
    content: value.content,
    canonicalBody: value.canonicalBody,
    loc: at(5),
    ...rest,
  });
  const skillsOf = (skill: Value): Block => ({
    ...block([fieldOf('s', skill, 2)], 'skills'),
    content: { type: 'ObjectContent', properties: { s: skill }, loc: at(1) },
  });
  const kinds = (events: ProvenanceEvent[]): string[] =>
    events.map(({ path, action, strategy }) => `${path} ${action} ${strategy}`);

  it('says by its kind how a field of a skill was changed', () => {
    const before = skillsOf({ description: 'd', references: ['./a.md'] });
    const after = skillsOf({ description: 'z', references: ['./a.md', './b.md'] });
    const written = block([fieldOf('description', 'z', 6), fieldOf('references', ['./b.md'], 7)]);

    const events = kinds(
      collectExtensionEvents(extend('skills.s', written), 'skills.s', {
        before: [before],
        after: [after],
      })
    );

    expect(events).toContain('skills.s.description replaced replace');
    expect(events).toContain('skills.s.references appended append');
  });

  it('replaces the target list of an entry only when it had one', () => {
    const guards = (entry: Value): Block => ({
      ...block([fieldOf('g', entry, 2)], 'guards'),
      content: { type: 'ObjectContent', properties: { g: entry }, loc: at(1) },
    });
    const written = block([fieldOf('g', { onlyFor: ['cursor'] }, 6)]);
    const run = (entry: Value): string[] =>
      kinds(
        collectExtensionEvents(extend('guards', written), 'guards', {
          before: [guards(entry)],
          after: [guards({ onlyFor: ['cursor'] })],
        })
      );

    expect(run({ onlyFor: ['claude'] })).toContain('guards.g.onlyFor replaced replace');
    expect(run({ content: 'x' })).toContain('guards.g.onlyFor appended merge');
  });

  it('takes the kind from the layer which the merge recorded', () => {
    const layer = (rest: Record<string, Value>): Value => ({
      property: 'content',
      strategy: 'prepend',
      action: 'merged',
      source: 'p.prs',
      ...rest,
    });
    const skill = {
      content: 'x',
      __layerTrace: [layer({}), layer({ source: 'other.prs' }), layer({ action: 'eaten' }), 'x'],
    };
    const written = block([fieldOf('content', 'x', 6), fieldOf('params', { a: 1 }, 7)]);

    const events = kinds(
      collectExtensionEvents(extend('skills.s', written), 'skills.s', {
        before: [],
        after: [skillsOf(skill)],
      })
    );

    expect(events).toContain('skills.s.content merged prepend');
    expect(events).toContain('skills.s.params merged merge');
  });

  it('knows the skill when the whole block is extended', () => {
    const skill = { description: 'z', custom: 'c' };
    const written = block([fieldOf('s', skill, 6)]);

    const events = kinds(
      collectExtensionEvents(extend('skills', written), 'skills', {
        before: [],
        after: [skillsOf(skill)],
      })
    );

    expect(events).toContain('skills.s.description replaced replace');
    expect(events).toContain('skills.s.custom merged mixed');
  });

  it.each<[string, Value, string]>([
    ['a text', 'x', 'skills.s'],
    ['a list', ['x'], 'skills.s'],
    ['a field of a skill', { params: { a: 1 } }, 'skills.s.params'],
    ['nothing', 'x', 'skills.none.deep.er'],
    ['the whole block', 'x', 'skills'],
  ])('works for a target which is %s', (_name, skill, path) => {
    const written = block([textOf('more', 6), fieldOf('a', 1, 7), ...listOf([['b', 8]])]);

    const events = collectExtensionEvents(extend(path, written), path, {
      before: [],
      after: [skillsOf(skill)],
    });

    expect(events.map(({ operation }) => operation)).toContain('extend');
  });

  it.each<BlockContent>([
    { type: 'TextContent', value: 'x', loc: at(1) },
    { type: 'MixedContent', properties: { s: { content: 'x' } }, loc: at(1) },
  ])('works for a block with $type', (content) => {
    const written = block([fieldOf('content', 'x', 6)]);

    const events = kinds(
      collectExtensionEvents(extend('skills.s', written), 'skills.s', {
        before: [],
        after: [{ ...skillsOf({ content: 'x' }), content }],
      })
    );

    expect(events).toContain('skills.s.content replaced replace');
  });

  it('marks only the fields with `!` as replaced', () => {
    const written = block([fieldOf('f', 'x', 6), fieldOf('g', 'y', 7)]);
    const extension = extend('s', written, {
      replacements: [{ property: 'f', loc: at(6) }] as ExtendBlock['replacements'],
    });

    const events = kinds(collectExtensionEvents(extension, 's', { before: [], after: [written] }));

    expect(events).toEqual(['s merged merge', 's.f replaced replace', 's.g merged merge']);
  });
});

describe('normalizeProvenanceFiles', () => {
  it('makes the file of a removed value safe like the others', () => {
    const entry: ProvenanceEntry = {
      path: 's',
      kind: 'block',
      source: at(1, '/work/app/p.prs'),
      history: [
        {
          operation: 'declaration',
          action: 'removed',
          source: at(1, '/work/app/p.prs'),
          chain: [],
          removed: { path: 's.f', source: at(2, '/work/app/base.prs') },
        },
      ],
    };

    const safe = normalizeProvenanceFiles(
      { version: 1, entry: '/work/app/p.prs', entries: [entry] },
      '/work/app'
    );

    expect(safe.entries[0]!.history[0]!.removed).toEqual({
      path: 's.f',
      source: at(2, 'base.prs'),
    });
  });
});
