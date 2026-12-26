import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { parseDocument } from 'yaml';
import type { BaseFormatter } from '../base-formatter.js';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CodexFormatter } from '../formatters/codex.js';
import { CrushFormatter } from '../formatters/crush.js';
import { FactoryFormatter } from '../formatters/factory.js';
import { GitHubFormatter } from '../formatters/github.js';
import { WindsurfFormatter } from '../formatters/windsurf.js';
import { blockFrontmatter } from '../raw-frontmatter.js';

const loc = { file: 'test.prs', line: 1, column: 1 };

/** The frontmatter which a target writes for one skill. Fails when it is no valid YAML. */
function writtenFields(formatter: BaseFormatter, skill: Record<string, Value>): unknown {
  const properties = { s: { description: 'd', content: 'Text.', ...skill } };
  const program: Program = {
    type: 'Program',
    loc,
    uses: [],
    extends: [],
    blocks: [
      { type: 'Block', name: 'skills', loc, content: { type: 'ObjectContent', properties, loc } },
    ],
  };
  const files = formatter.format(program, { version: 'full' }).additionalFiles ?? [];
  const content = files.find(({ path }) => path.endsWith('/s/SKILL.md'))?.content ?? '';
  const document = parseDocument(/^---\n([\s\S]*?)\n---/.exec(content)?.[1] ?? '');
  expect(document.errors, content).toEqual([]);
  return document.toJS();
}

describe('blockFrontmatter', () => {
  it.each([
    ['a block mapping', 'name:  s # why\r\ntools:  [a,  b]\r\n'],
    ['text which is no mapping', '- a'],
    ['invalid YAML', '{ name: s, name: t }'],
    ['dots inside a block text', 'text: |\n  ...\n  more'],
    ['a key which starts with dots', 'name: s\n...custom: x'],
  ])('should keep %s as written', (_name, raw) => {
    expect(blockFrontmatter(raw)).toBe(raw);
  });

  it.each([
    ['a { } mapping', '{ name: s, id: 9007199254740993 }', 'name: s\nid: 9007199254740993'],
    [
      'quotes and comments',
      "{\n  # first\n  name: 's', # why\n  x: 1\n}",
      "# first\nname: 's' # why\nx: 1",
    ],
    ['a start marker', '--- { name: s }', 'name: s'],
    ['an empty mapping', '# before\n{} # after\n... # end', '# before\n# after\n# end'],
    ['a key with dots before an end marker', '...a: x\r\n...\r\n', '...a: x'],
    ['an end marker', 'name: s\r\ntools:  [a,  b]\r\n...', 'name: s\r\ntools:  [a,  b]'],
  ])('should write one field per line for %s', (_name, raw, expected) => {
    expect(blockFrontmatter(raw)).toBe(expected);
  });

  it('should ignore a value which is no text', () => {
    expect(blockFrontmatter(undefined)).toBeUndefined();
  });
});

describe('skills of a SKILL.md with a { } mapping or an end marker', () => {
  const targets: Array<[string, () => BaseFormatter]> = [
    ['claude', () => new ClaudeFormatter()],
    ['codex', () => new CodexFormatter()],
    ['crush', () => new CrushFormatter()],
    ['factory', () => new FactoryFormatter()],
    ['github', () => new GitHubFormatter()],
    ['windsurf', () => new WindsurfFormatter()],
  ];

  it.each(targets)('should write valid fields for %s', (_name, make) => {
    for (const raw of [
      '{ name: s, description: d }',
      '{\n  name: s,\n  description: d\n}',
      '{ name: s, description: d }\n...',
      'name: s\ndescription: d\n...',
      '{}',
      '{}\n...',
      '...',
    ]) {
      const fields = writtenFields(make(), { __rawFrontmatter: raw });
      expect(fields, raw).toEqual({ name: 's', description: 'd' });
    }
  });

  it.each([
    ['name', '{ description: d, license: MIT }', { name: 's', description: 'd', license: 'MIT' }],
    ['description', '{ name: s }', { name: 's', description: 'd' }],
    ['description before an end marker', 'name: s\n...', { name: 's', description: 'd' }],
  ])('should add a missing %s', (_name, raw, expected) => {
    expect(writtenFields(new CodexFormatter(), { __rawFrontmatter: raw })).toEqual(expected);
  });

  it.each([
    ['a { } mapping', '{ name: s, description: d }'],
    ['a { } mapping with a model', '{ name: s, description: d, model: gpt-5 }'],
    ['a { } mapping with an end marker', '{ name: s, description: d }\n...'],
    ['a block with an end marker', 'name: s\ndescription: d\n...'],
    ['only an end marker', '...'],
  ])('should add the model of the .prs file to %s for claude', (_name, raw) => {
    const fields = writtenFields(new ClaudeFormatter(), { model: 'sonnet', __rawFrontmatter: raw });
    expect(fields).toEqual({ name: 's', description: 'd', model: 'sonnet' });
  });

  it('should read model and params in a { } mapping like those of a block for claude', () => {
    const raw = 'name: s, description: d, model: gpt-5, params: { a: { type: string } }';
    const fields = writtenFields(new ClaudeFormatter(), { __rawFrontmatter: `{ ${raw} }` });
    expect(fields).toEqual({ name: 's', description: 'd' });
  });
});
