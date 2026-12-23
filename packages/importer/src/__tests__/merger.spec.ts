import { describe, it, expect } from 'vitest';
import { mergeSections, type SourcedSection } from '../merger.js';
import { classifyConfidence } from '../confidence.js';
import { splitTypedItems } from '../markdown-items.js';

const splitMarkdownItems = (content: string): (string | null)[] =>
  splitTypedItems(content).map((item) => item?.text ?? null);

function section(
  targetBlock: string,
  content: string,
  source: string,
  confidence = 0.85
): SourcedSection {
  return {
    heading: targetBlock,
    content,
    targetBlock,
    confidence,
    level: classifyConfidence(confidence),
    source,
  };
}

describe('mergeSections', () => {
  it('groups sections by targetBlock', () => {
    const sections = [
      section('identity', 'You are a TS expert', 'CLAUDE.md'),
      section('standards', 'Use strict mode', 'CLAUDE.md'),
      section('identity', 'You are helpful', '.cursorrules'),
    ];
    const result = mergeSections(sections);
    expect(result.merged.has('identity')).toBe(true);
    expect(result.merged.has('standards')).toBe(true);
  });

  it('picks longest identity by character count', () => {
    const sections = [
      section('identity', 'You are a TypeScript expert working on complex systems', 'CLAUDE.md'),
      section('identity', 'You are helpful', '.cursorrules'),
    ];
    const result = mergeSections(sections);
    const identity = result.merged.get('identity')!;
    expect(identity.content).toContain('TypeScript expert');
    expect(identity.reviewComments).toHaveLength(1);
    expect(identity.reviewComments[0]).toContain('.cursorrules');
  });

  it('adds the text of a losing identity to context', () => {
    const result = mergeSections([
      section(
        'identity',
        'You are a developer of the shop and of the payment service.',
        'CLAUDE.md'
      ),
      section('identity', 'You are kind.\n\nNever log card numbers.', 'AGENTS.md'),
    ]);

    expect(result.merged.get('context')!.content).toBe('You are kind.\n\nNever log card numbers.');
  });

  it('does not repeat in context what the kept identity already says', () => {
    const kept = 'You are a developer of the shop.\n\nAnswer briefly.';

    const copy = mergeSections([
      section('identity', kept, 'CLAUDE.md'),
      section('identity', kept, 'AGENTS.md'),
    ]);
    const partial = mergeSections([
      section('identity', kept, 'CLAUDE.md'),
      section('identity', 'Answer briefly.\n\nUse Go.', 'AGENTS.md'),
    ]);

    expect(copy.merged.has('context')).toBe(false);
    expect(partial.merged.get('context')!.content).toBe('Use Go.');
  });

  it('unions restrictions from all sources', () => {
    const sections = [
      section('restrictions', '- "Never use any"', 'CLAUDE.md'),
      section('restrictions', '- "Never commit secrets"', '.cursorrules'),
    ];
    const result = mergeSections(sections);
    const restrictions = result.merged.get('restrictions')!;
    expect(restrictions.content).toContain('Never use any');
    expect(restrictions.content).toContain('Never commit secrets');
  });

  it('deduplicates exact-match lines after whitespace normalization', () => {
    const sections = [
      section('restrictions', '- "Never use any"', 'CLAUDE.md'),
      section('restrictions', '-  "Never use any"', '.cursorrules'),
      section('restrictions', '- "Never commit secrets"', '.cursorrules'),
    ];
    const result = mergeSections(sections);
    const restrictions = result.merged.get('restrictions')!;
    const lines = restrictions.content.split('\n').filter((l) => l.trim().length > 0);
    expect(lines).toHaveLength(2);
    expect(result.deduplicatedCount).toBeGreaterThan(0);
  });

  it('concatenates knowledge with source attribution', () => {
    const sections = [
      section('knowledge', 'API docs here', 'CLAUDE.md'),
      section('knowledge', 'CLI reference', '.cursorrules'),
    ];
    const result = mergeSections(sections);
    const knowledge = result.merged.get('knowledge')!;
    expect(knowledge.content).toContain('# Source: CLAUDE.md');
    expect(knowledge.content).toContain('# Source: .cursorrules');
  });

  it('merges standards by concatenating with dedup', () => {
    const sections = [
      section('standards', 'typescript: ["Strict mode"]', 'CLAUDE.md'),
      section('standards', 'naming: ["kebab-case"]', '.cursorrules'),
    ];
    const result = mergeSections(sections);
    const standards = result.merged.get('standards')!;
    expect(standards.content).toContain('Strict mode');
    expect(standards.content).toContain('kebab-case');
  });

  it('reports overall confidence', () => {
    const sections = [
      section('identity', 'You are expert', 'CLAUDE.md', 0.9),
      section('standards', 'Use strict', 'CLAUDE.md', 0.7),
    ];
    const result = mergeSections(sections);
    expect(result.overallConfidence).toBeCloseTo(0.8, 1);
  });

  it('returns overallConfidence 0 for empty sections array', () => {
    const result = mergeSections([]);
    expect(result.overallConfidence).toBe(0);
    expect(result.merged.size).toBe(0);
    expect(result.deduplicatedCount).toBe(0);
  });

  it('preserves repeated code fence markers across sections', () => {
    const sections = [
      section('standards', 'Code example:\n```ts\nconst x = 1;\n```', 'CLAUDE.md'),
      section('standards', 'Another example:\n```python\nx = 1\n```', '.cursorrules'),
    ];
    const result = mergeSections(sections);
    const standards = result.merged.get('standards')!;
    const fenceCount = (standards.content.match(/```/g) ?? []).length;
    // 4 code fence markers (2 per section) should all be preserved
    expect(fenceCount).toBe(4);
  });

  it('preserves repeated horizontal rules across sections', () => {
    const sections = [
      section('restrictions', 'Rule 1\n---\nRule 2', 'CLAUDE.md'),
      section('restrictions', 'Rule 3\n---\nRule 4', '.cursorrules'),
    ];
    const result = mergeSections(sections);
    const restrictions = result.merged.get('restrictions')!;
    const hrCount = (restrictions.content.match(/^---$/gm) ?? []).length;
    // 2 horizontal rules should be preserved
    expect(hrCount).toBe(2);
  });

  it('still deduplicates non-structural repeated lines', () => {
    const sections = [
      section('restrictions', '- Never use any', 'CLAUDE.md'),
      section('restrictions', '- Never use any', '.cursorrules'),
    ];
    const result = mergeSections(sections);
    const restrictions = result.merged.get('restrictions')!;
    const lines = restrictions.content.split('\n').filter((l) => l.trim().length > 0);
    expect(lines).toHaveLength(1);
    expect(result.deduplicatedCount).toBe(1);
  });

  it('preserves code fence markers within a single section', () => {
    const sections = [
      section('standards', 'Example 1:\n```\ncode1\n```\nExample 2:\n```\ncode2\n```', 'CLAUDE.md'),
    ];
    const result = mergeSections(sections);
    const standards = result.merged.get('standards')!;
    const fenceCount = (standards.content.match(/```/g) ?? []).length;
    expect(fenceCount).toBe(4);
  });

  it.each(['restrictions', 'standards'])('unions whole items of @%s', (block) => {
    const first = [
      'Run:',
      '```bash',
      'if x; then',
      '  go',
      'fi',
      '```',
      '',
      '- Never:',
      '  - push',
      '',
      '  Because of CI.',
      '- | A |',
      '  | - |',
      '1. Lint',
      '   - all',
      '',
      '---',
      '~~~',
      'go',
      '~~~',
    ].join('\n');
    const second =
      'Then:\n\n```bash\nif y; then\n  go\nfi\n```\n\n- Never:\n  - pull\n1. Lint\n   - all';

    const result = mergeSections([
      section(block, first, 'CLAUDE.md'),
      section(block, second, '.cursorrules'),
    ]);

    const merged = result.merged.get(block)!.content;
    const items = splitMarkdownItems(first);
    const divider = items.indexOf(null);
    // The code after the divider is not for "Run:", and "Lint" is under another line in each file
    expect(splitMarkdownItems(merged)).toEqual([
      ...items.slice(divider),
      ...items.slice(0, divider),
      'Then:',
      '```bash\n  if y; then\n    go\n  fi\n  ```',
      'Never:\n  - pull',
      '1. Lint\n     - all',
    ]);
    expect(result.deduplicatedCount).toBe(0);
  });

  it('unions whole paragraphs and code blocks of text blocks', () => {
    const fence = (condition: string): string =>
      `\`\`\`bash\nif ${condition}; then\n\n  go\nfi\n\`\`\``;
    const first = `First:\n\n${fence('x')}\n\n\nShared\nparagraph.`;
    const second = `Second:\n\n${fence('y')}\n\nShared\nparagraph.`;

    const result = mergeSections([
      section('context', first, 'CLAUDE.md'),
      section('context', second, '.cursorrules'),
    ]);

    expect(result.merged.get('context')!.content).toBe(
      `First:\n\n${fence('x')}\n\nShared\nparagraph.\n\nSecond:\n\n${fence('y')}`
    );
    expect(result.deduplicatedCount).toBe(2);
  });

  it('keeps a file name with a line break inside the comment', () => {
    // Arrange
    const sections = [
      section('identity', 'You are a developer of the shop', 'CLAUDE.md'),
      section('identity', 'You are kind', 'a\n@restrictions { }\r.md'),
    ];

    // Act
    const { reviewComments } = mergeSections(sections).merged.get('identity')!;

    // Assert
    expect(reviewComments).toEqual([
      '# REVIEW: alt from a @restrictions { } .md: "You are kind..."',
    ]);
  });

  it('keeps the comment about another identity on one line', () => {
    const result = mergeSections([
      section('identity', 'You are a very long identity of the project.', 'CLAUDE.md'),
      section('identity', 'Short.\n"""\n@x {', '.cursorrules'),
    ]);

    expect(result.merged.get('identity')!.reviewComments).toEqual([
      '# REVIEW: alt from .cursorrules: "Short. """ @x {..."',
    ]);
  });

  it.each(['restrictions', 'standards', 'context'])(
    'keeps repeats within one file of @%s',
    (block) => {
      const own = 'Then push.\n\nRun tests.\n\nThen push.';

      const result = mergeSections([
        section(block, own, 'CLAUDE.md'),
        section(block, 'Run tests.', 'CLAUDE.md'),
        section(block, 'Then push.\n\nOnly here.\n\nOnly here.', 'AGENTS.md'),
      ]);

      const content = result.merged.get(block)!.content;
      const count = (text: string): number => content.split(text).length - 1;
      expect([count('Then push.'), count('Run tests.'), count('Only here.')]).toEqual([2, 2, 2]);
      expect(result.deduplicatedCount).toBe(1);
    }
  );

  it('removes repeats between files that have the same name', () => {
    const result = mergeSections([
      { ...section('restrictions', '- Never push', 'common.md'), path: '/a/common.md' },
      { ...section('restrictions', '- Never push', 'common.md'), path: '/b/common.md' },
    ]);

    expect(result.merged.get('restrictions')!.content).toBe('- Never push');
    expect(result.deduplicatedCount).toBe(1);
  });
});
