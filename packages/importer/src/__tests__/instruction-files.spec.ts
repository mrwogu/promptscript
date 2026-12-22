import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blockBodyToContent } from '@promptscript/core';
import { parseCanonical } from '@promptscript/parser';
import { importFile } from '../importer.js';
import { importMultipleFiles } from '../multi-importer.js';
import { githubParser } from '../parsers/github.js';

describe('instruction files and line endings', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-instructions-'));
    await mkdir(join(dir, '.github/instructions'), { recursive: true });
    await mkdir(join(dir, 'more/.github/instructions'), { recursive: true });
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function guardsOf(files: Record<string, string>): Promise<unknown> {
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(dir, name), content);
    }
    const result = await importMultipleFiles(
      Object.keys(files).map((name) => join(dir, name)),
      { projectName: 'test' }
    );
    expect(result.files.get('project.prs')).toContain('@use ./guards');
    const parsed = parseCanonical(result.files.get('guards.prs')!, { filename: 'guards.prs' });
    expect(parsed.errors).toEqual([]);
    return blockBodyToContent(parsed.ast!.blocks[0]!.body);
  }

  const instruction = (applyTo: string, body = '# API\n\nUse REST.'): string =>
    `---\n${applyTo}\n---\n\n${body}\n`;

  it.each([
    ['a list', 'applyTo:\n  - "src/**"\n  - test/**', ['src/**', 'test/**']],
    ['a list without indent', "applyTo:\n- 'src/**'", ['src/**']],
    ['a scalar', 'applyTo: "src/**"', ['src/**']],
    ['an unquoted scalar', 'applyTo: src/**', ['src/**']],
    ['comma separated globs', 'applyTo: "src/**, test/**"', ['src/**', 'test/**']],
    ['braces', 'applyTo: "**/*.{ts,tsx},docs/**"', ['**/*.{ts,tsx}', 'docs/**']],
    ['an inline list', 'applyTo: ["src/**", "test/**"]', ['src/**', 'test/**']],
    ['a scalar with a comment', 'applyTo: "a/**" # only a', ['a/**']],
    ['a list with a comment line', 'applyTo:\n  - a\n  # c\n  - b', ['a', 'b']],
    ['a list with a blank line', 'applyTo:\n  - a\n\n  - b', ['a', 'b']],
    ['a multi-line inline list', 'applyTo: [\n  "a",\n  "b"\n]', ['a', 'b']],
    ['a folded block', 'applyTo: >-\n  a/**,b/**', ['a/**', 'b/**']],
    ['a literal block', 'applyTo: |\n  a/**', ['a/**']],
    ['a value on the next line', 'applyTo:\n  "a/**"', ['a/**']],
    ['a quoted key', '"applyTo": a', ['a']],
    ['a list item with a comma', 'applyTo:\n  - "a,b"', ['a', 'b']],
    ['a glob that starts with a class', 'applyTo: "[ab]*.ts"', ['[ab]*.ts']],
  ])('writes @guards for applyTo as %s', async (_name, applyTo, expected) => {
    const guards = await guardsOf({
      '.github/instructions/api.instructions.md': instruction(applyTo),
    });

    expect(guards).toMatchObject({
      properties: { api: { applyTo: expected, description: 'API' } },
    });
  });

  it.each([
    ['a nested list', 'applyTo:\n  - [a, b]'],
    ['an empty string', 'applyTo: ""'],
    ['null', 'applyTo: null'],
    ['a number', 'applyTo: 3'],
    ['broken YAML', 'applyTo: **/*.ts'],
    ['an unclosed quote', 'applyTo: "a'],
  ])('takes no glob from applyTo as %s', (_name, applyTo) => {
    const [section] = githubParser.parse(instruction(applyTo), 'notes.md');

    expect(section!.metadata).toBeUndefined();
  });

  it('keeps both files that have the same name and an odd name', async () => {
    const guards = await guardsOf({
      '.github/instructions/api.v2.instructions.md': instruction('applyTo:\n  - a', 'One.'),
      'more/.github/instructions/api.v2.instructions.md': instruction('applyTo:\n  - b', 'Two.'),
    });

    expect(guards).toMatchObject({
      properties: { 'api.v2': { applyTo: ['a'] }, 'api.v2-2': { applyTo: ['b'] } },
    });
  });

  it.each([
    'true',
    'false',
    'null',
    'enum',
    'range',
    'as',
    'into',
    'use',
    'extend',
    'inherit',
    'meta',
    'constructor',
  ])('writes a file named %s as a guard that parses', async (name) => {
    const guards = await guardsOf({
      [`.github/instructions/${name}.instructions.md`]: instruction('applyTo: a'),
    });

    expect(Object.keys((guards as { properties: object }).properties)).toEqual([name]);
  });

  it.each([
    ['__proto__', 'proto'],
    ['', 'rules'],
  ])('gives a file named "%s" another guard name', async (name, expected) => {
    const guards = await guardsOf({
      [`.github/instructions/${name}.instructions.md`]: instruction('applyTo: a'),
    });

    expect(Object.keys((guards as { properties: object }).properties)).toEqual([expected]);
  });

  it.each([
    ['the frontmatter', 'description: Rules for the API\napplyTo: a', 'Rules for the API'],
    ['the heading', 'description: ""\napplyTo: a', 'API'],
  ])('takes the guard description from %s', async (_name, frontmatter, expected) => {
    const guards = await guardsOf({
      '.github/instructions/api.instructions.md': instruction(frontmatter),
    });

    expect(guards).toMatchObject({ properties: { api: { description: expected } } });
  });

  it.each([
    ['another key', 'applyTo: a\nexcludeAgent: "code-review"', '"excludeAgent"'],
    ['a description that is not text', 'applyTo: a\ndescription: [x]', '"description"'],
  ])('warns about %s, with the file', async (_name, frontmatter, expected) => {
    const file = join(dir, '.github/instructions/api.instructions.md');
    await writeFile(file, instruction(frontmatter));

    const single = await importFile(file);
    const multi = await importMultipleFiles([file], { projectName: 'test' });

    for (const warnings of [single.warnings, multi.warnings]) {
      expect(warnings).toEqual([expect.stringContaining(expected)]);
      expect(warnings[0]).toContain(file);
    }
  });

  it('reads headings of a file with CRLF line endings', async () => {
    await writeFile(
      join(dir, 'CLAUDE.md'),
      'You are a dev.\r\n\r\n## Restrictions\r\n\r\n- Never push\r\n'
    );

    const result = await importMultipleFiles([join(dir, 'CLAUDE.md')], { projectName: 'test' });

    expect(result.files.get('restrictions.prs')).toContain('- "Never push"');
    expect([...result.files.values()].join('')).not.toContain('\r');
  });
});
