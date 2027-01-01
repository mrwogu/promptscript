import { describe, expect, it } from 'vitest';
import {
  createOutputPlan,
  describeOutputCollision,
  describeOverlongOutputs,
  isMainFileCollision,
  normalizeOutputCollisionKey,
  normalizeOutputPath,
  OutputPlanPathError,
  truncateOverlongPlan,
  truncateToUtf8Bytes,
  utf8ByteLength,
  type OutputArtifact,
  type OutputPlanCandidate,
  type SharedFileRank,
} from '../output-plan.js';

describe('output plan', () => {
  it('normalizes portable relative paths and rejects escapes', () => {
    expect(normalizeOutputPath('./nested//file.md')).toBe('nested/file.md');
    expect(normalizeOutputPath(String.raw`nested\file.md`)).toBe('nested/file.md');

    expect(() => normalizeOutputPath('../outside.md')).toThrow(OutputPlanPathError);
    expect(() => normalizeOutputPath('/outside.md')).toThrow(OutputPlanPathError);
    expect(() => normalizeOutputPath('C:/outside.md')).toThrow(OutputPlanPathError);
  });

  it('uses a stable case-folded key without changing the reported path', () => {
    const plan = createOutputPlan([
      {
        owner: 'first',
        output: { path: './Foo\\README.md', content: 'first' },
      },
      {
        owner: 'second',
        output: { path: 'foo/readme.md', content: 'second' },
      },
    ]);

    expect(normalizeOutputCollisionKey('./Foo\\README.md')).toBe('foo/readme.md');
    expect(plan.collisions).toEqual([
      expect.objectContaining({
        path: 'foo/readme.md',
        existingOwner: 'first',
        incomingOwner: 'second',
        resolution: 'replace-existing',
      }),
    ]);
    expect(plan.files.map((file) => file.path)).toEqual(['foo/readme.md']);
    expect(plan.files[0]?.originalPath).toBe('foo/readme.md');

    const preservedPlan = createOutputPlan([
      {
        owner: 'first',
        output: { path: 'Foo.md', content: 'first' },
      },
      {
        owner: 'resource',
        role: 'resource',
        output: { path: 'foo.md', content: 'second' },
      },
    ]);
    expect(preservedPlan.files[0]?.path).toBe('Foo.md');
  });

  it('rejects empty output paths and validates managed paths', () => {
    expect(() => normalizeOutputPath('')).toThrow(OutputPlanPathError);
    expect(() => normalizeOutputPath('.')).toThrow(OutputPlanPathError);

    const plan = createOutputPlan([
      {
        owner: 'owner',
        output: {
          path: 'output.md',
          content: 'content',
          managedOutputDirectories: ['', '.', './nested//'],
          managedOutputFiles: [''],
        },
      },
    ]);

    expect(plan.managedPaths).toEqual({
      directories: ['.', 'nested'],
      files: [],
    });
    expect(() =>
      createOutputPlan([
        {
          owner: 'owner',
          output: {
            path: 'output.md',
            content: 'content',
            managedOutputDirectories: ['/outside'],
          },
        },
      ])
    ).toThrow(OutputPlanPathError);
    expect(() =>
      createOutputPlan([
        {
          owner: 'owner',
          output: {
            path: 'output.md',
            content: 'content',
            managedOutputFiles: ['../outside'],
          },
        },
      ])
    ).toThrow(OutputPlanPathError);
  });

  it('plans nothing for an omitted artifact and its nested files', () => {
    const plan = createOutputPlan([
      {
        owner: 'bundle',
        output: {
          path: 'prompts/index.json',
          content: '',
          omit: true,
          managedOutputDirectories: ['prompts'],
          additionalFiles: [{ path: 'prompts/a.json', content: '{}' }],
        },
      },
      { owner: 'claude', output: { path: 'CLAUDE.md', content: 'x' } },
    ]);

    expect(plan.files.map((file) => file.path)).toEqual(['CLAUDE.md']);
    expect(plan.managedPaths.directories).toEqual([]);
    expect(plan.omittedManagedDirectories).toEqual([
      { owner: 'bundle', directory: 'prompts', primaryFile: 'index.json' },
    ]);
  });

  it('flattens nested resources and keeps deterministic path order', () => {
    const candidates: OutputPlanCandidate[] = [
      {
        owner: 'factory',
        output: {
          path: './AGENTS.md',
          content: 'main',
          managedOutputDirectories: ['./.factory/rules', '.factory/rules', '.'],
          managedOutputFiles: ['.factory/hooks.json'],
          additionalFiles: [
            {
              path: '.factory/rules/one.md',
              content: 'one',
              additionalFiles: [
                { path: '.factory/rules/scripts/run.sh', content: 'run', mode: 0o755 },
              ],
            },
          ],
        },
      },
    ];

    const plan = createOutputPlan(candidates);

    expect(plan.files.map((file) => file.path)).toEqual([
      '.factory/rules/one.md',
      '.factory/rules/scripts/run.sh',
      'AGENTS.md',
    ]);
    expect(plan.resources.map((file) => file.path)).toEqual([
      '.factory/rules/one.md',
      '.factory/rules/scripts/run.sh',
    ]);
    expect(plan.resources[1]?.mode).toBe(0o755);
    expect(plan.managedPaths).toEqual({
      directories: ['.', '.factory/rules'],
      files: ['.factory/hooks.json'],
    });
  });

  it('resolves identical and conflicting collisions deterministically', () => {
    const candidates: OutputPlanCandidate[] = [
      {
        owner: 'first',
        output: {
          path: 'shared.md',
          content: 'same',
          managedOutputDirectories: ['first'],
          managedOutputFiles: ['first.json'],
        },
      },
      {
        owner: 'resource-owner',
        role: 'resource',
        output: {
          path: 'resource-root.md',
          content: 'resource root',
          additionalFiles: [{ path: 'shared.md', content: 'different' }],
        },
      },
      {
        owner: 'second',
        output: {
          path: 'shared.md',
          content: 'same',
          managedOutputDirectories: ['second'],
          managedOutputFiles: ['second.json'],
        },
      },
      {
        owner: 'third',
        output: {
          path: 'shared.md',
          content: 'replacement',
          managedOutputDirectories: ['third'],
          managedOutputFiles: ['third.json'],
        },
      },
    ];

    const plan = createOutputPlan(candidates);

    expect(plan.outputs.get('shared.md')?.content).toBe('replacement');
    expect(plan.owners.get('shared.md')).toBe('third');
    expect(plan.outputs.get('shared.md')?.managedOutputDirectories).toEqual([
      'third',
      'first',
      'second',
    ]);
    expect(plan.outputs.get('shared.md')?.managedOutputFiles).toEqual([
      'third.json',
      'first.json',
      'second.json',
    ]);
    expect(plan.collisions).toEqual([
      expect.objectContaining({
        path: 'shared.md',
        existingOwner: 'first',
        incomingOwner: 'resource-owner',
        resolution: 'preserve-existing',
      }),
      expect.objectContaining({
        path: 'shared.md',
        existingOwner: 'first',
        incomingOwner: 'second',
        identical: true,
        resolution: 'merge-identical',
      }),
      expect.objectContaining({
        path: 'shared.md',
        existingOwner: 'first',
        incomingOwner: 'third',
        resolution: 'replace-existing',
      }),
    ]);
  });

  it('retains cleanup ownership from a losing primary candidate', () => {
    const plan = createOutputPlan([
      {
        owner: 'old-target',
        output: {
          path: 'AGENTS.md',
          content: 'old',
          managedOutputDirectories: ['.old-target'],
        },
      },
      {
        owner: 'new-target',
        output: {
          path: 'agents.md',
          content: 'new',
          managedOutputDirectories: ['.new-target'],
        },
      },
    ]);

    expect(plan.outputs.get('agents.md')?.managedOutputDirectories).toEqual([
      '.new-target',
      '.old-target',
    ]);
    expect(plan.managedPaths.directories).toEqual(['.new-target', '.old-target']);
  });

  it('compares structured merge semantics deeply', () => {
    const merge = {
      format: 'json' as const,
      owner: 'promptscript',
      operations: [{ path: 'hooks.PreToolUse', value: { command: 'check' } }],
    };
    const createPair = (incomingMerge: unknown): ReturnType<typeof createOutputPlan> =>
      createOutputPlan([
        {
          owner: 'first',
          output: { path: 'settings.json', content: '{}', merge },
        },
        {
          owner: 'second',
          output: {
            path: 'settings.json',
            content: '{}',
            merge: incomingMerge as typeof merge,
          },
        },
      ]);

    expect(createPair(structuredClone(merge)).collisions[0]?.identical).toBe(true);
    expect(createPair(undefined).collisions[0]?.identical).toBe(false);
    expect(createPair(null).collisions[0]?.identical).toBe(false);
    expect(createPair({ ...merge, operations: [] }).collisions[0]?.identical).toBe(false);
    expect(
      createPair({
        ...merge,
        operations: [{ path: 'hooks.PreToolUse', value: 'different' }],
      }).collisions[0]?.identical
    ).toBe(false);
    expect(
      createPair({
        ...merge,
        operations: [{ path: 'hooks.PreToolUse', value: { command: 'check', extra: true } }],
      }).collisions[0]?.identical
    ).toBe(false);
    expect(
      createPair({
        ...merge,
        operations: [{ path: 'hooks.PreToolUse', value: { different: 'check' } }],
      }).collisions[0]?.identical
    ).toBe(false);
    expect(
      createPair({
        ...merge,
        operations: [{ path: 'hooks.PostToolUse', value: { command: 'check' } }],
      }).collisions[0]?.identical
    ).toBe(false);
  });

  it('retains structured merge data and modes', () => {
    const merge = {
      format: 'json' as const,
      owner: 'promptscript',
      operations: [{ path: 'hooks.PreToolUse', value: { command: 'check' } }],
    };

    const plan = createOutputPlan([
      {
        owner: 'claude',
        output: { path: 'settings.json', content: '{}', mode: 0o640, merge },
      },
    ]);

    expect(plan.outputs.get('settings.json')).toEqual(
      expect.objectContaining({ mode: 0o640, merge })
    );
  });
});

describe('main files with one path', () => {
  const main = (owner: string, rank?: SharedFileRank): OutputPlanCandidate => ({
    owner,
    output: { path: 'AGENTS.md', content: owner, managedOutputDirectories: [`.${owner}`] },
    ...(rank ? { rank } : {}),
  });
  const owners = (...candidates: OutputPlanCandidate[]): string[] =>
    createOutputPlan(candidates).files.map((file) => file.owner);

  it('takes the better rank in both orders', () => {
    expect(owners(main('whole', 1), main('usual'))).toEqual(['whole']);
    expect(owners(main('usual'), main('whole', 1))).toEqual(['whole']);
    expect(owners(main('part', 3), main('usual'))).toEqual(['usual']);
    expect(owners(main('usual'), main('part', 3))).toEqual(['usual']);
  });

  it('takes the last one with the same rank', () => {
    expect(owners(main('a', 1), main('b', 1))).toEqual(['b']);
    expect(owners(main('a'), main('b', 2))).toEqual(['b']);
  });

  it('compares a later file with the rank of the one in use', () => {
    expect(owners(main('usual'), main('whole', 1), main('other'))).toEqual(['whole']);
    expect(owners(main('part', 3), main('usual'), main('small', 3))).toEqual(['usual']);
  });

  const named = (owner: string, rank: SharedFileRank, content: string): OutputPlanCandidate => ({
    owner,
    rank,
    output: { path: 'AGENTS.md', content },
  });

  it('keeps the better rank of two equal files in both orders', () => {
    const [part, usual] = [named('part', 3, 'same'), named('usual', 2, 'same')];
    const small = named('small', 3, 'other');

    expect(owners(part, usual, small)).toEqual(['part']);
    expect(owners(usual, part, small)).toEqual(['usual']);
    expect(createOutputPlan([part, usual, small]).files[0]?.content).toBe('same');
  });

  it('keeps the rank of the main file next to an equal resource', () => {
    const resource: OutputPlanCandidate = {
      owner: 'extra',
      rank: 1,
      output: {
        path: 'extra.md',
        content: '',
        additionalFiles: [{ path: 'AGENTS.md', content: 'same' }],
      },
    };
    const usual = named('usual', 2, 'same');
    const other = named('other', 2, 'other');

    for (const candidates of [
      [resource, usual, other],
      [usual, resource, other],
    ]) {
      const plan = createOutputPlan(candidates);
      const file = plan.outputs.get('AGENTS.md');

      expect(file?.owner).toBe('other');
      expect(plan.collisions.filter(isMainFileCollision)).toHaveLength(1);
    }
  });

  it('lists a file which is a main file and a resource as a main file', () => {
    const skill = { path: 'skills/a/SKILL.md', content: 'same' };
    const resource = {
      owner: 'extra',
      output: { path: 'extra.md', content: '', additionalFiles: [skill] },
    };
    const injected: OutputPlanCandidate = { owner: 'extra', role: 'injected', output: skill };

    for (const first of [resource, injected]) {
      const plan = createOutputPlan([first, { owner: 'main', output: skill }]);

      expect(plan.outputs.get(skill.path)).toMatchObject({ role: 'primary', owner: 'extra' });
      expect(plan.outputs.get(skill.path)?.resourceOf).toBeUndefined();
      expect(plan.resources).toEqual([]);
      expect(plan.injected).toEqual([]);
    }
  });

  it('names the file which is used at the end, not one from between', () => {
    const { collisions } = createOutputPlan([main('usual'), main('whole', 1), main('last', 1)]);
    const messages = collisions.map((collision) => describeOutputCollision(collision).message);

    expect(messages).toEqual([
      expect.stringContaining(
        "The file of 'last' is used, the files of 'usual' and 'whole' are not written."
      ),
      expect.stringContaining("The file of 'last' is used, the file of 'whole' is not written."),
    ]);
  });

  it('names the used file also when two additional files came before it', () => {
    const extra = (owner: string): OutputPlanCandidate => ({
      owner,
      role: 'resource',
      output: { path: 'AGENTS.md', content: owner },
    });
    const { collisions } = createOutputPlan([extra('a'), extra('b'), main('c')]);
    const messages = collisions.map((collision) => describeOutputCollision(collision).message);

    expect(messages[0]).toContain("The file of 'c' is used.");
    expect(messages[1]).toContain('The latter will overwrite the former.');
  });

  it('does not suggest an output path for grok, which has a fixed one', () => {
    const [collision] = createOutputPlan([main('grok', 1), main('usual')]).collisions;

    expect(describeOutputCollision(collision!).suggestion).toBe(
      "Set `output` of 'usual' in promptscript.yaml to another path, or disable one of them."
    );
  });

  it('takes the rank of the file before the one of its target', () => {
    const cut = main('cut');
    cut.output.rank = 4;

    expect(owners(main('usual'), cut)).toEqual(['usual']);
    expect(owners(main('part', 3), cut)).toEqual(['part']);
  });

  it('reports a used file which is longer than one of the targets reads', () => {
    const limited = main('limited');
    limited.output.maxBytes = 7;
    // 8 bytes in 4 characters
    const long = named('long', 2, 'żółć');

    expect(describeOverlongOutputs(createOutputPlan([limited]))).toEqual([]);
    expect(describeOverlongOutputs(createOutputPlan([long]))).toEqual([]);
    expect(describeOverlongOutputs(createOutputPlan([limited, long]))).toEqual([
      {
        message:
          "'limited' reads only the first 7 bytes of 'AGENTS.md'. " +
          "The file of 'long' is used, and it has 8 bytes.",
        suggestion:
          'Make the instructions shorter. Another `output` path does not change the limit.',
      },
    ]);
  });

  it('has no read limit for a file which is not written', () => {
    const omitted = main('omitted');
    omitted.output.maxBytes = 1;
    omitted.output.omit = true;
    const plan = createOutputPlan([omitted]);

    expect(plan.readLimits).toBeUndefined();
    const limit = { path: 'AGENTS.md', target: 'a', maxBytes: 1 };
    expect(describeOverlongOutputs({ files: plan.files, readLimits: [limit] })).toEqual([]);
  });

  it('reports a truncated file with its uncut byte count even when the cut content fits', () => {
    const cut = named('codex', 4, 'a'.repeat(7));
    cut.output.maxBytes = 7;
    cut.output.truncatedFromBytes = 20;

    expect(describeOverlongOutputs(createOutputPlan([cut]))).toEqual([
      {
        message:
          "'codex' reads only the first 7 bytes of 'AGENTS.md'. " +
          "The file of 'codex' was cut from 20 bytes.",
        suggestion:
          'Make the instructions shorter. Another `output` path does not change the limit.',
      },
    ]);

    const full = named('kode', 2, 'a'.repeat(20));
    expect(describeOverlongOutputs(createOutputPlan([cut, full]))).toEqual([
      {
        message:
          "'codex' reads only the first 7 bytes of 'AGENTS.md'. " +
          "The file of 'kode' is used, and it has 20 bytes.",
        suggestion:
          'Make the instructions shorter. Another `output` path does not change the limit.',
      },
    ]);
  });

  it('truncates by UTF-8 bytes without splitting multi-byte code points or surrogates', () => {
    expect(truncateToUtf8Bytes('abcdef', 4)).toBe('abcd');
    expect(truncateToUtf8Bytes('ż'.repeat(5), 5)).toBe('żż');
    expect(utf8ByteLength(truncateToUtf8Bytes('ż'.repeat(5), 5))).toBe(4);
    const emojiCut = truncateToUtf8Bytes('🚀'.repeat(5), 10);
    expect(emojiCut).toBe('🚀🚀');
    expect(utf8ByteLength(emojiCut)).toBe(8);
    expect(new TextDecoder().decode(new TextEncoder().encode(emojiCut))).toBe(emojiCut);
  });

  it('demotes a truncateToMaxBytes candidate only when it exceeds maxBytes', () => {
    const overlong = named('codex', 2, 'a'.repeat(20));
    overlong.output.maxBytes = 10;
    overlong.output.truncateToMaxBytes = true;
    const part = named('hermes', 3, 'short');
    expect(createOutputPlan([overlong, part]).owners.get('AGENTS.md')).toBe('hermes');

    const fitting = named('codex', 2, 'a'.repeat(10));
    fitting.output.maxBytes = 10;
    fitting.output.truncateToMaxBytes = true;
    expect(createOutputPlan([fitting, part]).owners.get('AGENTS.md')).toBe('codex');

    const kodeLong = named('kode', 2, 'a'.repeat(20));
    expect(createOutputPlan([overlong, kodeLong]).owners.get('AGENTS.md')).toBe('kode');
    expect(createOutputPlan([kodeLong, overlong]).owners.get('AGENTS.md')).toBe('kode');

    const kodeFit = named('kode', 2, 'a'.repeat(10));
    const mergedShort = createOutputPlan([fitting, kodeFit]).outputs.get('AGENTS.md');
    expect(mergedShort?.owner).toBe('codex');
    expect(mergedShort?.truncateToMaxBytes).toBeUndefined();
  });

  it.each([
    ['2', 'ż', 3],
    ['3', '€', 5],
    ['4', '🚀', 7],
  ])('does not cut a character of %s bytes in the middle', (_, character, maxBytes) => {
    const cut = truncateToUtf8Bytes(character.repeat(3), maxBytes);

    expect(cut).toBe(character);
  });

  it('cuts an overlong file and reports its whole size', () => {
    const codex = named('codex', 2, 'żółć');
    codex.output.maxBytes = 5;
    codex.output.truncateToMaxBytes = true;

    const plan = truncateOverlongPlan(createOutputPlan([codex]));

    expect(plan.files).toEqual([
      expect.objectContaining({ content: 'żó', truncatedFromBytes: 8, owner: 'codex' }),
    ]);
    expect(plan.outputs.get('AGENTS.md')).toBe(plan.files[0]);
    expect(describeOverlongOutputs(plan)).toEqual([
      expect.objectContaining({
        message:
          "'codex' reads only the first 5 bytes of 'AGENTS.md'. " +
          "The file of 'codex' was cut from 8 bytes.",
      }),
    ]);
  });

  it('keeps the other files of a plan with a cut file', () => {
    const codex = named('codex', 2, 'too long');
    codex.output.maxBytes = 3;
    codex.output.truncateToMaxBytes = true;
    codex.output.additionalFiles = [{ path: 'extra.md', content: 'an extra file' }];
    const injected: OutputPlanCandidate = {
      owner: 'hooks',
      role: 'injected',
      output: { path: 'hooks.json', content: '{}' },
    };
    const whole = createOutputPlan([codex, injected]);

    const plan = truncateOverlongPlan(whole);

    expect(plan.outputs.get('AGENTS.md')?.content).toBe('too');
    expect(plan.outputs.size).toBe(3);
    expect(plan.resources).toEqual(whole.resources);
    expect(plan.resources).toHaveLength(1);
    expect(plan.injected).toEqual(whole.injected);
    expect(plan.injected).toHaveLength(1);
  });

  it.each<[string, Partial<OutputArtifact>]>([
    ['is as long as the limit', { maxBytes: 4, truncateToMaxBytes: true }],
    ['only has a limit', { maxBytes: 3 }],
    ['has no limit', { truncateToMaxBytes: true }],
  ])('does not cut a file which %s', (_, fields) => {
    const file = named('codex', 2, 'text');
    Object.assign(file.output, fields);
    const plan = createOutputPlan([file]);

    expect(truncateOverlongPlan(plan)).toBe(plan);
  });

  it('uses the whole one of two equal files when only the other would be cut', () => {
    const codex = named('codex', 2, 'too long');
    codex.output.maxBytes = 3;
    codex.output.truncateToMaxBytes = true;
    const kode = named('kode', 2, 'too long');

    const plans = [createOutputPlan([codex, kode]), createOutputPlan([kode, codex])];

    expect(plans.map(({ collisions }) => collisions[0]?.resolution)).toEqual([
      'replace-existing',
      'preserve-existing',
    ]);
    for (const plan of plans) {
      expect(plan.owners.get('AGENTS.md')).toBe('kode');
      expect(truncateOverlongPlan(plan)).toBe(plan);
    }
  });

  it('keeps the cleanup folders of the file which is not written', () => {
    const [file] = createOutputPlan([main('whole', 1), main('usual')]).files;

    expect(file?.managedOutputDirectories).toEqual(['.whole', '.usual']);
  });

  it('replaces a resource also with a worse rank', () => {
    const resource: OutputPlanCandidate = {
      owner: 'extra',
      role: 'resource',
      output: { path: 'AGENTS.md', content: 'extra' },
    };

    expect(owners(resource, main('part', 3))).toEqual(['part']);
    const [collision] = createOutputPlan([resource, main('part', 3)]).collisions;
    expect(isMainFileCollision(collision!)).toBe(false);
    expect(describeOutputCollision(collision!).message).toContain('latter will overwrite');
  });

  it('loses nothing when a main file replaces one which repeats the main file of its target', () => {
    const short = { path: 'AGENTS.md', content: 'short', repeatsMainFile: true };
    const target: OutputPlanCandidate = {
      owner: 'extra',
      output: { path: 'extra.md', content: 'extra', additionalFiles: [short] },
    };
    const lossless = (...candidates: OutputPlanCandidate[]): unknown[] =>
      createOutputPlan(candidates).collisions.map((collision) => collision.lossless);

    expect(lossless(target, main('usual'))).toEqual([true]);
    expect(lossless(main('usual'), target)).toEqual([true]);
    expect(lossless(target, main('whole', 1), main('usual'))).toEqual([true, undefined]);
    // A later target replaces the main file too, so the text is not in the plan any more
    const later = { owner: 'later', output: { path: 'extra.md', content: 'later' } };
    expect(lossless(target, main('usual'), later)).toEqual([undefined, undefined]);
    // An equal file of another target keeps the text, whichever of the two comes first
    const equal = { owner: 'equal', output: { path: 'extra.md', content: 'extra' } };
    expect(lossless(equal, target, main('usual'))).toEqual([undefined, true]);
    expect(lossless(target, equal, main('usual'))).toEqual([undefined, true]);
  });

  it('reports only the main file when it has the path of the file which repeats it', () => {
    const target: OutputPlanCandidate = {
      owner: 'extra',
      output: {
        path: 'AGENTS.md',
        content: 'extra',
        additionalFiles: [{ path: 'AGENTS.md', content: 'short', repeatsMainFile: true }],
      },
    };

    for (const candidates of [[target], [target, main('usual')], [main('whole', 1), target]]) {
      const reported = createOutputPlan(candidates).collisions.filter(({ lossless }) => !lossless);

      expect(reported).toHaveLength(candidates.length - 1);
      expect(reported.every(isMainFileCollision)).toBe(true);
    }
  });

  it('loses something when only one of two targets with the same file repeats it', () => {
    const short = { path: 'AGENTS.md', content: 'short' };
    const withFile = (owner: string, file: OutputArtifact): OutputPlanCandidate => ({
      owner,
      output: { path: `${owner}.md`, content: owner, additionalFiles: [file] },
    });
    const repeats = withFile('a', { ...short, repeatsMainFile: true });
    const last = (...candidates: OutputPlanCandidate[]): unknown =>
      createOutputPlan([...candidates, main('usual')]).collisions.at(-1)?.lossless;

    expect(last(repeats, { ...repeats, owner: 'b' })).toBe(true);
    expect(last(repeats, withFile('b', short))).toBeUndefined();
    expect(last(withFile('b', short), repeats)).toBeUndefined();
    expect(last(repeats, named('b', 2, 'short'))).toBeUndefined();
  });

  it('names the used file, the other one and what to do', () => {
    const [collision] = createOutputPlan([main('whole', 1), main('usual')]).collisions;

    expect(isMainFileCollision(collision!)).toBe(true);
    expect(describeOutputCollision(collision!)).toEqual({
      message:
        "Output path 'AGENTS.md' is written by both 'whole' and 'usual' with different content " +
        "or write settings. The file of 'whole' is used, the file of 'usual' is not written.",
      suggestion:
        "Set `output` of 'usual' or 'whole' in promptscript.yaml to another path, " +
        'or disable one of them.',
    });
  });
});
