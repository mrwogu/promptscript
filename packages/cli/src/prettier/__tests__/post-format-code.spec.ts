import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BrowserCompiler, VirtualFileSystem } from '@promptscript/browser-compiler';
import type { FormatterOutput } from '@promptscript/compiler';
import type { Logger } from '@promptscript/core';
import { postFormatWithPrettier } from '../post-format.js';

const logger: Logger = { warn: () => undefined, debug: () => undefined, verbose: () => undefined };
const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

/** A project folder of its own, because Prettier caches the config of a folder. */
async function projectRoot(prettierrc?: object): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'prs-post-format-'));
  roots.push(root);
  if (prettierrc) await writeFile(join(root, '.prettierrc'), JSON.stringify(prettierrc));
  return root;
}

// Runs the real Prettier, so these tests show what ends up in the file.
async function format(content: string, prettierrc?: object): Promise<string> {
  const outputs = new Map<string, FormatterOutput>([['a', { path: 'TEST.md', content }]]);
  await postFormatWithPrettier(outputs, await projectRoot(prettierrc), logger);
  return outputs.get('a')!.content;
}

/** A second run must not change the file again, or `--check` would never pass. */
async function formatTwice(content: string, prettierrc?: object): Promise<string> {
  const first = await format(content, prettierrc);
  expect(await format(first, prettierrc)).toBe(first);
  return first;
}

const fence = (language: string, code: string): string => `\`\`\`${language}\n${code}\n\`\`\`\n`;

const HELM = fence('yaml', 'image: {{ .Values.image }}\nports:   [80,443]');
const AUTO_HELM = fence('yaml', 'image: { { .Values.image } }\nports: [80, 443]');

describe('postFormatWithPrettier code blocks', () => {
  it.each([
    ['a Helm line in yaml', HELM],
    ['json', fence('json', '{"a":1,"b":[1,2]}')],
    ['ts', fence('ts', "const a = {b:1}\nif (a = 1) run( 'x' )")],
    ['a broken snippet', fence('ts', 'const b = {')],
    ['a fence inside of a longer fence', `\`\`\`\`markdown\n${HELM}\`\`\`\`\n`],
    ['a code block in a list', '- item\n\n  ```yaml\n  a:    1\n  ```\n'],
  ])('keeps %s as written', async (_, content) => {
    expect(await format(content)).toBe(content);
  });

  it('still formats the front matter and the text around a code block', async () => {
    const content = `---\nname: 'x'\ntools: [a,b]\n---\n\n*  item\n\n${HELM}`;

    expect(await format(content)).toBe(`---\nname: "x"\ntools: [a, b]\n---\n\n- item\n\n${HELM}`);
  });

  it('formats a file which is only front matter', async () => {
    expect(await format("---\nname: 'x'\n---\n")).toBe('---\nname: "x"\n---\n');
  });

  it.each([
    ['for all files', { embeddedLanguageFormatting: 'auto' }],
    [
      'in an override for markdown',
      { overrides: [{ files: '*.md', options: { embeddedLanguageFormatting: 'auto' } }] },
    ],
  ])('formats code when the project asks for it %s', async (_, prettierrc) => {
    expect(await format(HELM, prettierrc)).toBe(AUTO_HELM);
  });

  it('leaves the front matter alone when the project switches embedded formatting off', async () => {
    const content = "---\nname: 'x'\n---\n\ntext\n";

    expect(await format(content, { embeddedLanguageFormatting: 'off' })).toBe(content);
  });

  it('keeps a code block in its fence after a closing line with a trailing space', async () => {
    const code = '~~~yaml\na: 1\n---\nb: 2\n~~~\n';

    const result = await formatTwice(`---\nname: x\n--- \n\n${code}`);

    expect(result).toContain(fence('yaml', 'a: 1\n---\nb: 2'));
  });

  it.each([
    ['with CRLF line ends', '---\r\ntools: [a,b]\r\n---\r\n'],
    ['without a line end at the end', '---\ntools: [a,b]\n---'],
  ])('formats the front matter %s on the first run', async (_, content) => {
    expect(await formatTwice(content)).toContain('tools: [a, b]');
    expect(await formatTwice(`${content}\n${HELM}`)).toContain('tools: [a, b]');
  });

  it('joins front matter and body with the line end of the project', async () => {
    const result = await formatTwice(`---\nname: x\n---\nHi\n\n${HELM}`, { endOfLine: 'crlf' });

    expect(result).toContain('---\r\n\r\nHi\r\n');
    expect(result.replaceAll('\r\n', '')).not.toContain('\n');
  });

  it.each([
    ['text', '*  a\n\n---\n'],
    ['code', `*  a\n\n---\n\n${HELM}`],
  ])('reads a second --- block before %s as body', async (_, body) => {
    const result = await formatTwice(`---\nname: x\n---\n---\n${body}`);

    expect(result).toContain('---\n\n- a\n');
  });

  it('takes a thematic break at the start as no front matter', async () => {
    const content = `***\n\n${HELM}\n***\n`;

    expect(await formatTwice(content)).toContain(HELM);
  });

  it('takes a --- which is never closed as no front matter', async () => {
    expect(await formatTwice(`---\n\n${HELM}`)).toContain(HELM);
  });

  it('writes the same yaml block as the browser compiler', async () => {
    const source = `@meta { id: "t" syntax: "1.6.0" }\n@knowledge { """\n${HELM}""" }\n`;
    const browser = await new BrowserCompiler({
      fs: new VirtualFileSystem({ 'project.prs': source }),
      formatters: ['claude'],
    }).compile('project.prs');
    const outputs = new Map(browser.outputs);
    const written = outputs.get('CLAUDE.md')!.content;

    await postFormatWithPrettier(outputs, await projectRoot(), logger);

    expect(written).toContain(HELM);
    expect(outputs.get('CLAUDE.md')!.content).toContain(HELM);
  });
});
