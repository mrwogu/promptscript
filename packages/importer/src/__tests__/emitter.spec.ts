import { describe, it, expect } from 'vitest';
import { blockBodyToContent } from '@promptscript/core';
import { parseCanonical } from '@promptscript/parser';
import { emitPrs, emitModularFiles } from '../emitter.js';
import { ConfidenceLevel } from '../confidence.js';
import type { ScoredSection } from '../confidence.js';
import type { MergedBlock } from '../merger.js';

function scored(overrides: Partial<ScoredSection> = {}): ScoredSection {
  return {
    heading: 'Test',
    content: 'Test content',
    targetBlock: 'context',
    confidence: 0.9,
    level: ConfidenceLevel.HIGH,
    ...overrides,
  };
}

describe('emitPrs', () => {
  it('emits @meta block with id and syntax', () => {
    const result = emitPrs([], { projectName: 'my-project' });
    expect(result).toContain('@meta {');
    expect(result).toContain('id: "my-project"');
    expect(result).toContain('syntax: "1.0.0"');
  });

  it('emits @identity with text content', () => {
    const sections = [scored({ targetBlock: 'identity', content: 'You are an expert developer.' })];
    const result = emitPrs(sections, { projectName: 'test' });
    expect(result).toContain('@identity {');
    expect(result).toContain('You are an expert developer.');
  });

  it('emits @standards with list content', () => {
    const sections = [
      scored({
        targetBlock: 'standards',
        content: '- Use TypeScript\n- Prefer interfaces',
      }),
    ];
    const result = emitPrs(sections, { projectName: 'test' });
    expect(result).toContain('@standards {');
  });

  it('emits @restrictions with list content', () => {
    const sections = [
      scored({ targetBlock: 'restrictions', content: "- Never use any\n- Don't skip tests" }),
    ];
    const result = emitPrs(sections, { projectName: 'test' });
    expect(result).toContain('@restrictions {');
  });

  it('emits @context with text content', () => {
    const sections = [scored({ targetBlock: 'context', content: 'This is a Node.js project.' })];
    const result = emitPrs(sections, { projectName: 'test' });
    expect(result).toContain('@context {');
  });

  it('emits @knowledge with text content', () => {
    const sections = [scored({ targetBlock: 'knowledge', content: '```bash\npnpm test\n```' })];
    const result = emitPrs(sections, { projectName: 'test' });
    expect(result).toContain('@knowledge {');
  });

  it('adds REVIEW comment for MEDIUM confidence sections', () => {
    const sections = [
      scored({
        targetBlock: 'standards',
        heading: 'Guidelines',
        confidence: 0.6,
        level: ConfidenceLevel.MEDIUM,
      }),
    ];
    const result = emitPrs(sections, { projectName: 'test' });
    expect(result).toContain('# REVIEW');
    expect(result).toContain('Guidelines');
  });

  it('adds REVIEW comment for LOW confidence sections', () => {
    const sections = [
      scored({
        targetBlock: 'context',
        heading: 'Random',
        confidence: 0.3,
        level: ConfidenceLevel.LOW,
      }),
    ];
    const result = emitPrs(sections, { projectName: 'test' });
    expect(result).toContain('# REVIEW');
  });

  it('does not add REVIEW comment for HIGH confidence sections', () => {
    const sections = [scored({ confidence: 0.9, level: ConfidenceLevel.HIGH })];
    const result = emitPrs(sections, { projectName: 'test' });
    expect(result).not.toContain('# REVIEW');
  });

  it('emits full file with multiple blocks', () => {
    const sections = [
      scored({ targetBlock: 'identity', content: 'You are an expert.' }),
      scored({ targetBlock: 'standards', content: '- Use TypeScript' }),
      scored({ targetBlock: 'restrictions', content: '- Never use any' }),
    ];
    const result = emitPrs(sections, { projectName: 'full-test' });
    expect(result).toContain('@meta {');
    expect(result).toContain('@identity {');
    expect(result).toContain('@standards {');
    expect(result).toContain('@restrictions {');
  });

  it('merges multiple sections with the same target block', () => {
    const sections = [
      scored({ targetBlock: 'standards', content: '- Rule 1' }),
      scored({ targetBlock: 'standards', content: '- Rule 2' }),
    ];
    const result = emitPrs(sections, { projectName: 'test' });
    // Should have one @standards block with both rules
    const matches = result.match(/@standards \{/g);
    expect(matches).toHaveLength(1);
    expect(result).toContain('Rule 1');
    expect(result).toContain('Rule 2');
  });

  it('handles empty sections array (meta-only output)', () => {
    const result = emitPrs([], { projectName: 'empty' });
    expect(result).toContain('@meta {');
    expect(result).not.toContain('@identity');
    expect(result).not.toContain('@standards');
  });

  it.each([
    ['triple quotes', 'Some text with """triple quotes""" inside.'],
    ['several triple quotes', 'Line with """quotes"""\nAnother """line"""'],
    ['four quotes', 'Text with """"four quotes"""" here.'],
    ['a backslash before triple quotes', 'Write \\""" here.'],
  ])('round-trips %s in every text block', (_name, content) => {
    const sections = ['identity', 'context', 'knowledge'].map((targetBlock) =>
      scored({ targetBlock, content })
    );

    const result = parseCanonical(emitPrs(sections, { projectName: 'test' }), {
      filename: 'project.prs',
    });

    expect(result.errors).toEqual([]);
    expect(result.ast?.blocks.map((block) => [block.name, blockBodyToContent(block.body)])).toEqual(
      ['identity', 'context', 'knowledge'].map((name) => [
        name,
        expect.objectContaining({ type: 'TextContent', value: content }),
      ])
    );
  });

  it('round-trips triple quotes in the identity of a modular project', () => {
    const blocks = new Map<string, MergedBlock>([
      [
        'identity',
        {
          targetBlock: 'identity',
          content: 'You write """ docstrings.',
          sources: ['CLAUDE.md'],
          confidence: 0.9,
          reviewComments: [],
        },
      ],
    ]);

    const project = emitModularFiles(blocks, { projectName: 'test' }).get('project.prs')!;
    const result = parseCanonical(project, { filename: 'project.prs' });

    expect(result.errors).toEqual([]);
    expect(blockBodyToContent(result.ast!.blocks[0]!.body)).toMatchObject({
      value: 'You write """ docstrings.',
    });
  });

  it('round-trips triple quotes in guards content', () => {
    const sections = [
      scored({
        targetBlock: 'guards',
        heading: 'security',
        content: 'Check for """injection""" attacks.',
        metadata: { entryName: 'security', applyTo: ['all'], description: 'Security rules' },
      }),
    ];

    const result = parseCanonical(emitPrs(sections, { projectName: 'test' }), {
      filename: 'project.prs',
    });

    expect(result.errors).toEqual([]);
    expect(blockBodyToContent(result.ast!.blocks[0]!.body)).toMatchObject({
      properties: {
        security: { content: { value: 'Check for """injection""" attacks.' } },
      },
    });
  });

  it('escapes quotes in the description and globs of a guard', () => {
    const sections = [
      scored({
        targetBlock: 'guards',
        content: 'Rules.',
        metadata: { entryName: 'api', applyTo: ['src/"a"/**'], description: 'The "api" layer' },
      }),
    ];

    const result = parseCanonical(emitPrs(sections, { projectName: 'test' }), {
      filename: 'project.prs',
    });

    expect(result.errors).toEqual([]);
    expect(blockBodyToContent(result.ast!.blocks[0]!.body)).toMatchObject({
      properties: { api: { applyTo: ['src/"a"/**'], description: 'The "api" layer' } },
    });
  });
});

describe('emitModularFiles', () => {
  function mergedBlock(overrides: Partial<MergedBlock> = {}): MergedBlock {
    return {
      targetBlock: 'context',
      content: 'Some context content',
      sources: ['CLAUDE.md'],
      confidence: 0.85,
      reviewComments: [],
      ...overrides,
    };
  }

  it('adds low-confidence review comment when block confidence < 0.5', () => {
    const blocks = new Map<string, MergedBlock>([
      ['context', mergedBlock({ targetBlock: 'context', confidence: 0.3 })],
    ]);
    const files = emitModularFiles(blocks, { projectName: 'test' });
    const contextFile = files.get('context.prs')!;
    expect(contextFile).toContain('# REVIEW: low confidence -- verify this mapping');
  });

  it('does not add low-confidence review comment when confidence >= 0.5', () => {
    const blocks = new Map<string, MergedBlock>([
      ['context', mergedBlock({ targetBlock: 'context', confidence: 0.7 })],
    ]);
    const files = emitModularFiles(blocks, { projectName: 'test' });
    const contextFile = files.get('context.prs')!;
    expect(contextFile).not.toContain('low confidence');
  });

  it('emits @restrictions in canonical array shape for modular and single-file output', () => {
    const restrictionContent = [
      '- Never expose "secrets" or C:\\keys',
      '  in logs or error messages',
      "* Don't skip tests",
      '1. Avoid force-pushing to main',
    ].join('\n');

    const blocks = new Map<string, MergedBlock>([
      ['restrictions', mergedBlock({ targetBlock: 'restrictions', content: restrictionContent })],
    ]);
    const files = emitModularFiles(blocks, { projectName: 'test' });
    const restrictionsFile = files.get('restrictions.prs')!;
    const parsedModular = parseCanonical(restrictionsFile, { filename: 'restrictions.prs' });
    expect(parsedModular.errors).toEqual([]);
    expect(parsedModular.ast?.blocks[0]?.body.shape).toBe('array');
    expect(restrictionsFile).toContain(
      '- "Never expose \\"secrets\\" or C:\\\\keys in logs or error messages"'
    );
    expect(restrictionsFile).toContain('- "Don\'t skip tests"');
    expect(restrictionsFile).toContain('- "Avoid force-pushing to main"');

    const single = emitPrs([scored({ targetBlock: 'restrictions', content: restrictionContent })], {
      projectName: 'test',
    });
    const parsedSingle = parseCanonical(single, { filename: 'project.prs' });
    expect(parsedSingle.errors).toEqual([]);
    expect(parsedSingle.ast?.blocks[0]?.body.shape).toBe('array');
  });

  it('emits plain-line @restrictions as canonical array items and falls back to text for code fences', () => {
    const plainRestrictions = 'Never commit credentials.\nDo not bypass CI checks.';
    const blocks = new Map<string, MergedBlock>([
      ['restrictions', mergedBlock({ targetBlock: 'restrictions', content: plainRestrictions })],
    ]);
    const plainFile = emitModularFiles(blocks, { projectName: 'test' }).get('restrictions.prs')!;
    const parsedPlain = parseCanonical(plainFile, { filename: 'restrictions.prs' });
    expect(parsedPlain.errors).toEqual([]);
    expect(parsedPlain.ast?.blocks[0]?.body.shape).toBe('array');

    const fencedRestrictions = 'Never run:\n```bash\nrm -rf /\n```';
    const fencedBlocks = new Map<string, MergedBlock>([
      ['restrictions', mergedBlock({ targetBlock: 'restrictions', content: fencedRestrictions })],
    ]);
    const fencedFile = emitModularFiles(fencedBlocks, { projectName: 'test' }).get(
      'restrictions.prs'
    )!;
    const parsedFenced = parseCanonical(fencedFile, { filename: 'restrictions.prs' });
    expect(parsedFenced.errors).toEqual([]);
    expect(parsedFenced.ast?.blocks[0]?.body.shape).toBe('text');
  });

  it('emits bullet-list @standards in canonical object shape for modular and single-file output', () => {
    const standardsContent = '- Use strict TypeScript\n- Prefer interfaces over type aliases';
    const blocks = new Map<string, MergedBlock>([
      ['standards', mergedBlock({ targetBlock: 'standards', content: standardsContent })],
    ]);
    const files = emitModularFiles(blocks, { projectName: 'test' });
    const standardsFile = files.get('standards.prs')!;
    const parsedModular = parseCanonical(standardsFile, { filename: 'standards.prs' });
    expect(parsedModular.errors).toEqual([]);
    expect(parsedModular.ast?.blocks[0]?.body.shape).toBe('object');

    const single = emitPrs([scored({ targetBlock: 'standards', content: standardsContent })], {
      projectName: 'test',
    });
    const parsedSingle = parseCanonical(single, { filename: 'project.prs' });
    expect(parsedSingle.errors).toEqual([]);
    expect(parsedSingle.ast?.blocks[0]?.body.shape).toBe('object');
  });
});
