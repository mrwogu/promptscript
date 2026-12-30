import { describe, it, expect } from 'vitest';
import type { Block, ObjectContent, PolicyDefinition, Program } from '@promptscript/core';
import { OriginRecord, POLICY_SCOPE } from '@promptscript/core';
import { evaluatePolicies } from '../evaluator.js';

// ============================================================
// Test helpers
// ============================================================

const LOC = { file: 'test.prs', line: 1, column: 1 };

function makeSkillsBlock(skills: Record<string, unknown>): Block {
  return {
    type: 'Block',
    name: 'skills',
    content: { type: 'ObjectContent', properties: skills } as ObjectContent,
    loc: LOC,
  };
}

function makeAst(blocks: Block[], exts: Program['extends'] = []): Program {
  return { type: 'Program', uses: [], blocks, extends: exts, loc: LOC };
}

// ============================================================
// layer-boundary
// ============================================================

describe('evaluatePolicies – layer-boundary', () => {
  const policy = {
    name: 'enforce-layers',
    kind: 'layer-boundary' as const,
    severity: 'error' as const,
    layers: ['@core', '@team', '@project'],
    maxDistance: 1,
  };

  it('returns no violations when skill has no layer trace', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: { description: 'test' },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });

  it('returns no violations when source is within maxDistance (adjacent layers)', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __baseSource: '@core/skills.prs',
          __layerTrace: [
            {
              property: 'content',
              source: '@team/overlay.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });

  it('produces a violation when source skips a layer (distance > maxDistance)', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __baseSource: '@core/skills.prs',
          __layerTrace: [
            // @project is 2 hops from @core, maxDistance=1
            {
              property: 'content',
              source: '@project/local.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(1);
    expect(violations[0]!).toMatchObject({
      policyName: 'enforce-layers',
      kind: 'layer-boundary',
      severity: 'error',
    });
    expect(violations[0]!.message).toContain('mySkill');
    expect(violations[0]!.message).toContain('@project');
    expect(violations[0]!.message).toContain('@core');
  });

  it('allows larger distance when maxDistance is increased', () => {
    // Arrange
    const relaxedPolicy = { ...policy, maxDistance: 2 };
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __baseSource: '@core/skills.prs',
          __layerTrace: [
            {
              property: 'content',
              source: '@project/local.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([relaxedPolicy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });

  it('skips trace entries whose registry is not in the layers list', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __baseSource: '@core/skills.prs',
          __layerTrace: [
            // @unknown is not in policy.layers — should be ignored, not violated
            {
              property: 'content',
              source: '@unknown/overlay.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });
});

// ============================================================
// property-protection
// ============================================================

describe('evaluatePolicies – property-protection', () => {
  const policy = {
    name: 'protect-content',
    kind: 'property-protection' as const,
    severity: 'error' as const,
    properties: ['content', 'trigger'],
  };

  it('returns no violations when skill has no layer trace', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: { description: 'test' },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });

  it('returns no violations when overridden property is not protected', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __layerTrace: [
            {
              property: 'description',
              source: '@team/overlay.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });

  it('produces a violation when a protected property is overridden', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __layerTrace: [
            {
              property: 'content',
              source: '@team/overlay.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(1);
    expect(violations[0]!).toMatchObject({
      policyName: 'protect-content',
      kind: 'property-protection',
      severity: 'error',
    });
    expect(violations[0]!.message).toContain('mySkill');
    expect(violations[0]!.message).toContain('content');
  });

  it('produces multiple violations for multiple protected properties overridden', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __layerTrace: [
            {
              property: 'content',
              source: '@team/overlay.prs',
              strategy: 'replace',
              action: 'override',
            },
            {
              property: 'trigger',
              source: '@team/overlay.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(2);
  });

  it('respects targetPattern — skips skills that do not match', () => {
    // Arrange
    const policyWithPattern = {
      ...policy,
      targetPattern: '@core/*',
    };
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          // composedFrom from @team, not @core — should not trigger
          __composedFrom: [{ source: '@team/skills.prs', phase: 'main' }],
          __layerTrace: [
            {
              property: 'content',
              source: '@project/local.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policyWithPattern], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });

  const registryAt = (directory: string): OriginRecord =>
    new OriginRecord({ registryDirectory: directory });

  it.each([
    ['', '@core/lint.prs'],
    ['/home/user/cache', '/home/user/cache/@core/lint.prs'],
  ])(
    'matches targetPattern against the record of a resolver, registry at "%s"',
    (directory, source) => {
      const ast = makeAst([
        makeSkillsBlock({
          mySkill: {
            __composedFrom: [{ name: 'lint', source, composedBlocks: [] }],
            __layerTrace: [
              { property: 'content', source: 'x.prs', strategy: 'replace', action: 'replaced' },
            ],
          },
        }),
      ]);

      const violations = evaluatePolicies(
        [{ ...policy, targetPattern: '@core/*' }],
        ast,
        registryAt(directory)
      );

      expect(violations).toHaveLength(1);
    }
  );

  const change = (source: string): Record<string, string> => ({
    property: 'content',
    source,
    strategy: 'replace',
    action: 'replaced',
  });
  const found = (
    targetPattern: string,
    skill: Record<string, unknown>,
    record?: OriginRecord
  ): number => {
    const ast = makeAst([makeSkillsBlock({ mySkill: skill })]);
    return evaluatePolicies([{ ...policy, targetPattern }], ast, record).length;
  };

  it.each([
    ['@platform/core/*', '@platform/core/lint.prs', 1],
    ['@platform/core/*', '@platform/core/security/lint.prs', 1],
    ['@platform/core/*', '@platform/other/lint.prs', 0],
    ['@core/lint', '@core/lint.prs', 1],
    ['@core/lint', '@core/lint/SKILL.md', 1],
    ['@core/lint.prs', String.raw`@core\lint.prs`, 1],
    ['@core/lint', '@core/sec/lint.prs', 0],
    ['@core', '@core/sec/lint.prs', 1],
    ['@co*/*', '@core/lint.prs', 1],
    ['*', '@core/lint.prs', 1],
    ['@*', 'project/lint.prs', 0],
    ['{@core/*,@platform/*}', '@platform/lint.prs', 1],
    ['{@core,@platform}/*', '@core/sec/lint.prs', 1],
    ['{@core/*,@platform/*}', '@team/lint.prs', 0],
    ['@core/', '@core/sec/lint.prs', 1],
    ['@core/lint/', '@core/lint.prs', 1],
    ['*', '/project/lint.prs', 1],
  ])('matches %s against a skill defined in %s', (pattern, file, expected) => {
    const skill = { __baseSource: file, __layerTrace: [change('/project/local.prs')] };

    expect(found(pattern, skill)).toBe(expected);
  });

  it('protects a skill against files which do not match the pattern only', () => {
    const skill = {
      __baseSource: '@core/skills.prs',
      __layerTrace: [change('@core/fix.prs'), change('@team/overlay.prs')],
    };

    expect(found('@core/*', skill)).toBe(1);
  });

  it.each([
    ['/r', '/r/@core/lint/SKILL.md'],
    [String.raw`C:\r`, String.raw`C:\r\@core\lint.prs`],
  ])('reads the registry folder below the root %s', (directory, file) => {
    const skill = { __baseSource: file, __layerTrace: [change('/project/local.prs')] };

    expect(found('@core/lint', skill, registryAt(directory))).toBe(1);
  });

  it('does not read a registry name from the folders of a disk path', () => {
    const skill = {
      __baseSource: '/srv/@core/project/.promptscript/skills/lint/SKILL.md',
      __layerTrace: [change('/srv/@core/project/.promptscript/local.prs')],
    };
    const record = new OriginRecord({ projectRoot: '/srv/@core/project' });

    expect(found('@core/*', skill, record)).toBe(0);
  });

  it('does not exempt a file of a project folder which has the name of a registry', () => {
    const skill = {
      __baseSource: '/project/registry/@core/skills.prs',
      __layerTrace: [change('/project/@core/fix.prs')],
    };
    const record = new OriginRecord({
      projectRoot: '/project',
      registryDirectory: '/project/registry',
    });

    expect(found('@core/*', skill, record)).toBe(1);
  });

  it('reads the files of equal definitions', () => {
    const skill = {
      __baseSource: '@platform/other/a.prs',
      __definitionBases: ['@platform/other/a.prs', '@platform/core/a.prs'],
      __layerTrace: [change('/project/local.prs')],
    };

    expect(found('@platform/core/*', skill)).toBe(1);
  });

  it('respects targetPattern — flags skills that match the pattern', () => {
    // Arrange
    const policyWithPattern = {
      ...policy,
      targetPattern: '@core/*',
    };
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          // composedFrom from @core — should trigger
          __composedFrom: [{ source: '@core/skills.prs', phase: 'main' }],
          __layerTrace: [
            {
              property: 'content',
              source: '@project/local.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policyWithPattern], ast);

    // Assert
    expect(violations).toHaveLength(1);
    expect(violations[0]!.message).toContain('content');
  });
});

// ============================================================
// registry-allowlist
// ============================================================

describe('evaluatePolicies – registry-allowlist', () => {
  const policy = {
    name: 'allowlist',
    kind: 'registry-allowlist' as const,
    severity: 'warning' as const,
    allowed: ['@core', '@team'],
  };

  it('returns no violations when skill has no layer trace', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: { description: 'test' },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });

  it('returns no violations when all source registries are allowed', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __layerTrace: [
            {
              property: 'content',
              source: '@core/skills.prs',
              strategy: 'replace',
              action: 'override',
            },
            {
              property: 'description',
              source: '@team/overlay.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });

  it('produces a violation when source registry is not allowed', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __layerTrace: [
            {
              property: 'content',
              source: '@rogue/overlay.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(1);
    expect(violations[0]!).toMatchObject({
      policyName: 'allowlist',
      kind: 'registry-allowlist',
      severity: 'warning',
    });
    expect(violations[0]!.message).toContain('@rogue');
  });

  it('ignores trace entries without a registry prefix', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __layerTrace: [
            // relative path — extractRegistry returns null, should be skipped
            { property: 'content', source: './local.prs', strategy: 'replace', action: 'override' },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });
});

// ============================================================
// Multiple policies
// ============================================================

describe('evaluatePolicies – multiple policies', () => {
  it('evaluates all policies and collects all violations', () => {
    // Arrange
    const policies = [
      {
        name: 'protect-content',
        kind: 'property-protection' as const,
        severity: 'error' as const,
        properties: ['content'],
      },
      {
        name: 'allowlist',
        kind: 'registry-allowlist' as const,
        severity: 'warning' as const,
        allowed: ['@core'],
      },
    ];

    const ast = makeAst([
      makeSkillsBlock({
        mySkill: {
          description: 'test',
          __layerTrace: [
            // Triggers property-protection (content is protected)
            // AND registry-allowlist (@rogue is not allowed)
            {
              property: 'content',
              source: '@rogue/overlay.prs',
              strategy: 'replace',
              action: 'override',
            },
          ],
        },
      }),
    ]);

    // Act
    const violations = evaluatePolicies(policies, ast);

    // Assert
    expect(violations).toHaveLength(2);
    const kinds = violations.map((v) => v.policyName);
    expect(kinds).toContain('protect-content');
    expect(kinds).toContain('allowlist');
  });

  it('returns empty when no policies are provided', () => {
    // Arrange
    const ast = makeAst([
      makeSkillsBlock({
        mySkill: { description: 'test' },
      }),
    ]);

    // Act
    const violations = evaluatePolicies([], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });

  it('returns empty when skills block is absent', () => {
    // Arrange
    const policy = {
      name: 'allowlist',
      kind: 'registry-allowlist' as const,
      severity: 'error' as const,
      allowed: ['@core'],
    };
    const ast = makeAst([]); // no blocks at all

    // Act
    const violations = evaluatePolicies([policy], ast);

    // Assert
    expect(violations).toHaveLength(0);
  });
});

// ============================================================
// extractRegistry
// ============================================================

describe('extractRegistry', () => {
  it('extracts the registry prefix from a scoped path', async () => {
    const { extractRegistry } = await import('../evaluator.js');
    expect(extractRegistry('@core/skills.prs')).toBe('@core');
    expect(extractRegistry('@team/overlay.prs')).toBe('@team');
    expect(extractRegistry(String.raw`C:\cache\@core\skills.prs`)).toBe('@core');
  });

  it('returns the full string when there is no slash', async () => {
    const { extractRegistry } = await import('../evaluator.js');
    expect(extractRegistry('@core')).toBe('@core');
  });

  it('returns null for paths not starting with @', async () => {
    const { extractRegistry } = await import('../evaluator.js');
    expect(extractRegistry('./local.prs')).toBeNull();
    expect(extractRegistry('relative/path.prs')).toBeNull();
  });

  it('extracts registry from resolved cache paths', async () => {
    const { extractRegistry } = await import('../evaluator.js');
    expect(
      extractRegistry('/home/user/.cache/registries/github.com/org/repo/v1.0.0/@core/skills.prs')
    ).toBe('@core');
    expect(extractRegistry('/project/.promptscript/registry/@team/overlay.prs')).toBe('@team');
  });

  it('returns null for absolute paths without registry prefix', async () => {
    const { extractRegistry } = await import('../evaluator.js');
    expect(extractRegistry('/home/user/project/local.prs')).toBeNull();
    expect(extractRegistry('/absolute/path/without/registry.prs')).toBeNull();
  });
});

describe('evaluatePolicies: what the record does not know for certain', () => {
  const record = new OriginRecord({
    projectRoot: '/p',
    fetchedDirectories: ['/cache'],
  });
  record.addRepository('/cache/core', ['https://host.test/core']);
  record.addRepository('/cache/project', ['https://host.test/project']);
  record.addRepository('/cache/mixed', ['https://host.test/project', 'https://evil.test/p']);
  record.addRepository('/cache/two', ['https://host.test/team', 'https://host.test/project']);
  const registries = {
    '@core': 'https://host.test/core',
    '@team': 'https://host.test/team',
    '@project': 'https://host.test/project',
  };
  const layers: PolicyDefinition = {
    name: 'layers',
    kind: 'layer-boundary',
    severity: 'error',
    layers: ['@core', '@team', '@project'],
  };
  const run = (base: string, source: string, policy: PolicyDefinition = layers) => {
    const scoped = { ...policy, [POLICY_SCOPE]: { registries } };
    const trace = [{ property: 'content', source, strategy: 'replace', action: 'replaced' }];
    const ast = makeAst([makeSkillsBlock({ s: { __baseSource: base, __layerTrace: trace } })]);
    return evaluatePolicies([scoped], ast, record).map((violation) => violation.message);
  };

  it.each([
    ['/cache/core/a.prs', '/cache/project/a.prs', '2 layer(s) away'],
    ['/cache/core/a.prs', '/cache/two/a.prs', 'not certainly'],
    ['/cache/core/a.prs', '/cache/mixed/a.prs', 'not certainly'],
    ['/cache/core/a.prs', '/cache/other/a.prs', 'unknown origin'],
    ['/cache/other/a.prs', '/cache/project/a.prs', 'skill of unknown origin'],
  ])('reports a change of %s by %s', (base, source, reason) => {
    expect(run(base, source)).toEqual([expect.stringContaining(reason)]);
  });

  it.each([
    ['/cache/core/a.prs', '/p/a.prs'],
    ['/p/a.prs', '/cache/project/a.prs'],
  ])('reports no change of %s by %s', (base, source) => {
    expect(run(base, source)).toEqual([]);
  });

  it('reports a file of unknown origin which no allowlist can name', () => {
    const allowlist: PolicyDefinition = {
      name: 'allowed',
      kind: 'registry-allowlist',
      severity: 'error',
      allowed: ['@core', '/cache/other'],
    };

    expect(run('/cache/core/a.prs', '/cache/other/a.prs', allowlist)).toEqual([
      expect.stringContaining("a file of unknown origin '/cache/other/a.prs'"),
    ]);
    expect(run('/cache/core/a.prs', '/cache/core/b.prs', allowlist)).toEqual([]);
  });

  it('reports no change by a file of the same layer', () => {
    const near = { ...layers, maxDistance: 0 } as PolicyDefinition;

    expect(run('/cache/core/a.prs', '/cache/core/b.prs', near)).toEqual([]);
    expect(run('/cache/core/a.prs', '/cache/project/b.prs', near)).toHaveLength(1);
  });

  it('protects a skill of an unknown defining file', () => {
    const protection: PolicyDefinition = {
      name: 'protected',
      kind: 'property-protection',
      severity: 'error',
      properties: ['content'],
      targetPattern: '@core/*',
    };

    expect(run('/cache/other/a.prs', '/p/a.prs', protection)).toHaveLength(1);
  });
});

describe('evaluatePolicies – a change with no record of the definition', () => {
  const skill = {
    __baseSource: '@core/s.prs',
    __layerTrace: [
      {
        property: 'content',
        source: '@other/o.prs',
        strategy: 'replace',
        action: 'replaced',
        bases: [],
      },
    ],
  };

  it.each<[string, PolicyDefinition]>([
    [
      'property-protection',
      {
        name: 'p',
        kind: 'property-protection',
        severity: 'error',
        properties: ['content'],
        targetPattern: '@core/*',
      },
    ],
    [
      'layer-boundary',
      {
        name: 'p',
        kind: 'layer-boundary',
        severity: 'error',
        layers: ['@core', '@team', '@other'],
      },
    ],
  ])('reads it as a change of the skill for %s', (_kind, policy) => {
    expect(evaluatePolicies([policy], makeAst([makeSkillsBlock({ a: skill })]))).toHaveLength(1);
  });
});

describe('evaluatePolicies: a change with a record of the definition', () => {
  const protection: PolicyDefinition = {
    name: 'p',
    kind: 'property-protection',
    severity: 'error',
    properties: ['content'],
    targetPattern: '@core/*',
  };
  const layers: PolicyDefinition = {
    name: 'p',
    kind: 'layer-boundary',
    severity: 'error',
    layers: ['@core', '@team', '@other'],
  };
  const count = (
    policy: PolicyDefinition,
    entry: Record<string, unknown>,
    bases: string[] = ['@core/s.prs', '@other/s.prs', 'own.prs']
  ): number => {
    const trace = { property: 'content', strategy: 'replace', action: 'replaced', ...entry };
    const skill = { __baseSource: bases[0], __definitionBases: bases, __layerTrace: [trace] };
    return evaluatePolicies([policy], makeAst([makeSkillsBlock({ a: skill })])).length;
  };

  it.each<[string, PolicyDefinition, string, number]>([
    ['a protected', protection, '@core/s.prs', 1],
    ['another', protection, '@other/s.prs', 0],
    ['a far', layers, '@core/s.prs', 1],
    ['a near', layers, '@other/s.prs', 0],
  ])('reads only the definition which was changed, %s one', (_case, policy, base, expected) => {
    expect(count(policy, { source: '@other/o.prs', bases: [base] })).toBe(expected);
  });

  it('takes an argument of the project, and none which a registry gives', () => {
    const argument = { argument: true, bases: ['@core/s.prs'] };

    expect(count(protection, { ...argument, source: 'own.prs' })).toBe(0);
    expect(count(protection, { ...argument, source: '@other/o.prs' })).toBe(1);
    expect(count(protection, { source: 'own.prs', bases: ['@core/s.prs'] })).toBe(1);
  });

  it('takes the own text of a skill of the project, and none of a registry skill', () => {
    const all = { ...protection, targetPattern: undefined } as PolicyDefinition;
    const text = { source: 'own/SKILL.md', ownText: true };

    expect(count(all, { ...text, bases: ['own.prs'] })).toBe(0);
    expect(count(all, { ...text, bases: ['own.prs', '@core/s.prs'] })).toBe(1);
    expect(count(all, text)).toBe(1);
  });
});
