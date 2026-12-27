import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Compiler } from '@promptscript/compiler';
import type { PromptScriptConfig } from '@promptscript/core';
import { parse as parseYaml } from 'yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectResolverOptions } from '../utils/project-config.js';
import { buildValidatorConfig } from '../utils/validator-config.js';

const PAGE = resolve(__dirname, '../../../../docs/reference/diagnostics.md');
const ENTRY = '.promptscript/project.prs';
const META = '@meta { id: "example" syntax: "1.6.0" }';
const FENCE = /^(`{3,})(\w+)(?: title="([^"]+)")?\n([\s\S]*?)\n\1$/gm;

interface Example {
  code: string;
  files: Map<string, string>;
}

function examplesOf(page: string): Example[] {
  return page
    .split(/^### /m)
    .slice(1)
    .flatMap((section) => {
      const code = section.slice(0, section.indexOf('\n')).trim();
      const files = new Map<string, string>();
      for (const [, , language, title, content = ''] of section.matchAll(FENCE)) {
        if (language !== 'bash') files.set(title ?? ENTRY, `${content}\n`);
      }
      return files.has(ENTRY) || files.has('promptscript.yaml') ? [{ code, files }] : [];
    });
}

/** Codes of the errors, their causes and the warnings which the example gives. */
async function codesOf(root: string, { files }: Example): Promise<string[]> {
  const entry = files.get(ENTRY) ?? '';
  files.set(ENTRY, entry.includes('@meta') ? entry : `${META}\n${entry}`);
  for (const [name, content] of files) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), content);
  }

  const config = {
    id: 'example',
    syntax: '1.6.0',
    targets: ['claude'],
    ...(parseYaml(files.get('promptscript.yaml') ?? '{}') as object),
  } as PromptScriptConfig;
  const compiler = new Compiler({
    resolver: projectResolverOptions(config, {
      projectRoot: root,
      registry: { path: './registry' },
      vendorDir: join(root, '.promptscript', 'vendor'),
    }),
    validator: buildValidatorConfig(config),
    models: config.models,
    formatters: config.targets as string[],
  });
  const result = await compiler.compile(join(root, ENTRY));

  return [
    ...result.errors.flatMap((error) => [error.code, error.causeCode ?? '']),
    ...result.warnings.map((warning) => warning.ruleId),
  ];
}

describe('examples of the diagnostic codes page', () => {
  let root = '';
  let examples: Example[] = [];

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-diagnostics-'));
    examples = examplesOf(await readFile(PAGE, 'utf8'));
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('give the code of their entry', async () => {
    const missed: string[] = [];

    for (const [index, example] of examples.entries()) {
      const codes = await codesOf(join(root, String(index)), example);
      if (!codes.includes(example.code)) missed.push(`${example.code}: ${codes.join(' ')}`);
    }

    expect(missed).toEqual([]);
    expect(examples.length).toBeGreaterThan(50);
  });
});
