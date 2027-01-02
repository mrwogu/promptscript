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
