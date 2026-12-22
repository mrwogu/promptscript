import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blockBodyToContent } from '@promptscript/core';
import { parseCanonical } from '@promptscript/parser';
import { ConfidenceLevel } from '../confidence.js';
import { emitModularFiles, emitPrs } from '../emitter.js';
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
    ['an unquoted deep glob', 'applyTo: **/*.ts', ['**/*.ts']],
    ['an unquoted star glob', 'applyTo: *.ts', ['*.ts']],
    ['a star list with a comment and a blank', 'applyTo:\n  # c\n\n  - **/*.ts', ['**/*.ts']],
    ['a star glob before a nested key', 'applyTo: *.ts\nother:\n  a: 1', ['*.ts']],
    ['a lone exclamation mark', 'applyTo:\n  - !\n  - a/**', ['a/**']],
    ['unquoted comma separated globs', 'applyTo: **/*.ts,**/*.tsx', ['**/*.ts', '**/*.tsx']],
    ['an unquoted glob with a comment', 'applyTo: **/*.ts # only ts', ['**/*.ts']],
    ['unquoted list items', 'applyTo:\n  - **/*.ts # a\n  - *.md', ['**/*.ts', '*.md']],
    ['a comment with a quote behind a star', "applyTo: *.ts # don't", ['*.ts']],
    ['unquoted negated list items', 'applyTo:\n  - a/**\n  - !src/x/**', ['a/**', '!src/x/**']],
    ['an unquoted negated scalar', 'applyTo: !src/x/**', ['!src/x/**']],
    ['one glob per line', 'applyTo: |\n  a/**\n  b/{c,d}/**', ['a/**', 'b/{c,d}/**']],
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
    ['an unquoted star in an inline list', 'applyTo: [*.ts]'],
    ['a star glob and other broken YAML', 'applyTo: **/*.ts\ndescription: "a'],
    ['an unquoted star value with quotes', 'applyTo: *.ts, "b"'],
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
    ['globs', 'globs-rules'],
    ['activation', 'activation-rules'],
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
    ['applyTo that gives no glob', 'applyTo: 3', '"applyTo"'],
    ['broken YAML', 'applyTo: a\ndescription: "x', 'not valid YAML'],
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

  it('does not warn about an unquoted glob', async () => {
    const file = join(dir, '.github/instructions/api.instructions.md');
    await writeFile(file, instruction('applyTo: **/*.ts\ndescription: **Bold** rules'));

    const result = await importFile(file);

    expect(result.warnings).toEqual([]);
    expect(result.prsContent).toContain('description: "**Bold** rules"');
  });

  it('keeps a block scalar next to an unquoted glob as it is', async () => {
    const file = join(dir, '.github/instructions/api.instructions.md');
    await writeFile(
      file,
      instruction('description: |\n  - *one* a\n  - !two\napplyTo: **/*.go\nglobs:\n- *.go')
    );

    const result = await importFile(file);

    expect(result.prsContent).toContain(String.raw`description: "- *one* a\n- !two"`);
    expect(result.prsContent).toContain('applyTo: ["**/*.go"]');
  });

  it('does not turn a list of another key into text', () => {
    const [section] = githubParser.parse(
      instruction('applyTo: *.go\nother:\n  - *.md'),
      'a.instructions.md'
    );

    expect(section!.metadata!['applyTo']).toEqual(['**']);
  });

  it.each([
    ['an empty list item', 'applyTo:\n  - a\n  -', 'list item'],
    ['a tag that YAML cannot resolve', 'applyTo: a\ndescription: !!x y', 'Unresolved tag'],
  ])('warns about %s without a Node warning', async (_name, frontmatter, expected) => {
    const file = join(dir, '.github/instructions/api.instructions.md');
    await writeFile(file, instruction(frontmatter));
    const emitted = vi.spyOn(process, 'emitWarning');

    const result = await importFile(file);

    expect(result.warnings).toEqual([expect.stringContaining(expected)]);
    expect(result.warnings[0]).toContain(file);
    expect(result.prsContent).toContain('applyTo: ["a"]');
    expect(emitted).not.toHaveBeenCalled();
    emitted.mockRestore();
  });

  it.each([
    ['a lone tag in a list', 'applyTo:\n  - ! a/x/**', 'starts with "! "'],
    ['a lone tag in an inline list', 'applyTo: [b, ! a/x/**]', 'starts with "! "'],
    ['a lone tag before a scalar', 'applyTo: ! a/x/**', 'starts with "! "'],
    ['two globs in a folded block', 'applyTo: >\n  a/**\n  b/**', 'space'],
    ['a glob continued on the next line', 'applyTo: a/**\n  b/**', 'space'],
  ])('warns about %s', async (_name, frontmatter, expected) => {
    const file = join(dir, '.github/instructions/api.instructions.md');
    await writeFile(file, instruction(frontmatter));

    const result = await importFile(file);

    expect(result.warnings).toEqual([expect.stringContaining(expected)]);
  });

  it('keeps applyTo next to a description with stars and an apostrophe', async () => {
    const file = join(dir, '.github/instructions/api.instructions.md');
    await writeFile(file, instruction("description: **Don't** do\napplyTo: a/**"));

    const result = await importFile(file);

    expect(result.warnings).toEqual([]);
    expect(result.prsContent).toContain('applyTo: ["a/**"]');
    expect(result.prsContent).toContain('description: "**Don\'t** do"');
  });

  it.each([
    ['no frontmatter', 'You are a reviewer.\n'],
    ['no applyTo', '---\ndescription: d\n---\n\nYou are a reviewer.\n'],
    ['empty frontmatter', '---\n---\nYou are a reviewer.\n'],
    ['a byte order mark', '\uFEFF---\ndescription: d\n---\nYou are a reviewer.\n'],
  ])('applies a file with %s to every file', async (_name, content) => {
    const file = join(dir, 'review.instructions.md');
    await writeFile(file, content);

    const single = await importFile(file);
    const multi = await importMultipleFiles([file], { projectName: 'test' });

    expect([...multi.files.keys()]).toEqual(['guards.prs', 'project.prs']);
    for (const warnings of [single.warnings, multi.warnings]) {
      expect(warnings).toEqual([expect.stringContaining('applies to every file')]);
    }
    expect(multi.files.get('project.prs')).not.toContain('@identity');
    for (const prs of [single.prsContent, multi.files.get('guards.prs')!]) {
      expect(prs).toContain('# REVIEW: review has no usable applyTo, so it applies to every file');
      expect(prs).toContain('applyTo: ["**"]');
      expect(prs).toContain('You are a reviewer.');
      expect(prs).not.toContain('---');
      expect(parseCanonical(prs, { filename: 'x.prs' }).errors).toEqual([]);
    }
  });

  it('keeps a first block that is not frontmatter', async () => {
    const file = join(dir, 'review.instructions.md');
    await writeFile(file, '---\nKEEP_ME\n---\n\nText.\n');

    const result = await importFile(file);

    expect(result.prsContent).toContain('KEEP_ME');
    expect(result.warnings).toEqual([expect.stringContaining('applies to every file')]);
  });

  it('warns about replaced quotes in a single and in a multi-file import', async () => {
    const file = join(dir, 'CLAUDE.md');
    await writeFile(file, 'You are a dev.\n\n## Project\n\nWrite `"""` docstrings.\n');

    const single = await importFile(file);
    const multi = await importMultipleFiles([file], { projectName: 'test' });

    for (const warnings of [single.emitWarnings, multi.warnings]) {
      expect(warnings.join('\n')).toMatch(/held three or more double quotes in a row/);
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

  it('removes repeats between two files with the same name', async () => {
    await writeFile(join(dir, 'CLAUDE.md'), '## Rules\n\n- Never push\n');
    await writeFile(join(dir, 'more/CLAUDE.md'), '## Rules\n\n- Never push\n');

    const result = await importMultipleFiles(
      [join(dir, 'CLAUDE.md'), join(dir, 'more/CLAUDE.md')],
      { projectName: 'test' }
    );

    expect(result.deduplicatedCount).toBe(1);
  });

  it('keeps the first reading when quoting makes the YAML worse', async () => {
    const file = join(dir, '.github/instructions/api.instructions.md');
    await writeFile(file, instruction('applyTo: a\ndescription: !x\n  more'));

    const result = await importFile(file);

    expect(result.warnings).toEqual([expect.stringContaining('Unresolved tag')]);
    expect(result.prsContent).toContain('applyTo: ["a"]');
  });

  it('keeps broken text between rules that has no key', async () => {
    const file = join(dir, 'review.instructions.md');
    await writeFile(file, '---\n- "KEEP_ME\n---\n\nText.\n');

    const result = await importFile(file);

    expect(result.prsContent).toContain('KEEP_ME');
  });

  it('writes a guard for a section that has no metadata', () => {
    const section = {
      heading: 'api',
      content: 'Use REST.',
      targetBlock: 'guards',
      confidence: 0.95,
      level: ConfidenceLevel.HIGH,
    };

    const single = emitPrs([section], { projectName: 'test' });
    const block = { ...section, sources: [], reviewComments: [] };
    const modular = emitModularFiles(new Map([['guards', block]]), { projectName: 'test' });

    expect(single).toContain('description: "api rules"');
    expect(modular.get('guards.prs')).toContain('@guards {');
  });
});
