import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Compiler } from '../compiler.js';
import type { CompilerOptions } from '../types.js';

type FormatterEntry = NonNullable<CompilerOptions['formatters']>[number];

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

async function compile(
  formatter: FormatterEntry,
  blocks: string,
  verbatimMarkdown = false
): Promise<Map<string, string>> {
  const directory = mkdtempSync(join(tmpdir(), 'prs-list-content-'));
  directories.push(directory);
  const registryPath = join(directory, 'registry');
  mkdirSync(registryPath);
  const entry = join(directory, 'project.prs');
  writeFileSync(
    entry,
    `@meta { id: "list-content" syntax: "1.4.0" }\n@identity { """You are a dev.""" }\n${blocks}`
  );

  const compiler = new Compiler({
    resolver: { registryPath, projectRoot: directory, cache: false },
    formatters: [formatter],
    verbatimMarkdown,
  });
  const result = await compiler.compile(entry);

  expect(result.errors).toEqual([]);
  return new Map([...result.outputs].map(([path, output]) => [path, output.content]));
}

const FACTORY_SPLIT = { name: 'factory', config: { version: 'multifile', rulesMode: 'split' } };
const FORMATTERS: FormatterEntry[] = [
  ...['claude', 'cursor', 'github', 'factory', 'codex', 'gemini', 'antigravity'].map((name) => ({
    name,
  })),
  FACTORY_SPLIT as FormatterEntry,
];
const label = (formatter: FormatterEntry): string => JSON.stringify(formatter);
const CASES = FORMATTERS.map((formatter) => [label(formatter), formatter] as const);

describe('fields of @restrictions', () => {
  const FIELDS = `@restrictions {
  rule: """
  Never commit secrets
  or keys
  """
  other: "Never push to main"
  network: ["no uploads", "no tunnels"]
  limits: { size: "1 MB" }
  offline: true
  unused: false
}`;

  it.each(CASES)('%s prints them as list items', async (_label, formatter) => {
    const output = [...(await compile(formatter, FIELDS)).values()].join('\n');

    expect(output).toContain(
      [
        '- Rule: Never commit secrets',
        '  or keys',
        '- Other: Never push to main',
        '- Network: no uploads, no tunnels',
        '- Limits: size: 1 MB',
        '- Offline',
      ].join('\n')
    );
    expect(output).not.toContain('Unused');
  });

  it.each(CASES)('%s prints them below the list', async (_label, formatter) => {
    const blocks =
      '@restrictions {\n  items: ["No eval", { scope: "api" }]\n  rule: "No secrets"\n}';

    const output = [...(await compile(formatter, blocks)).values()].join('\n');

    expect(output).toContain('- No eval\n- scope: api\n- Rule: No secrets');
  });

  it('github prints them in AGENTS.md too', async () => {
    const outputs = await compile({ name: 'github', config: { version: 'full' } }, FIELDS);

    expect(outputs.get('AGENTS.md')).toContain('- Other: Never push to main');
  });
});

describe('Markdown characters in list values', () => {
  const BLOCKS = `@context { note: "__context__" }
@standards {
  naming: ["__name__ in src/*", "\`__code__\`"]
  git: { format: "__git__" }
  config: { eslint: "__eslint__" extra: "__config__" }
  documentation: { note: "__docs__" }
  diagrams: { format: "__diagram__" }
}
@knowledge { note: "__knowledge__" }
@restrictions { - "No __item__" }`;
  const VALUES = [
    'name',
    'context',
    'git',
    'eslint',
    'config',
    'docs',
    'diagram',
    'knowledge',
    'item',
  ];

  it.each(CASES)('%s escapes them outside inline code', async (_label, formatter) => {
    const output = [...(await compile(formatter, BLOCKS)).values()].join('\n');

    for (const value of VALUES) {
      expect(output).toContain(String.raw`\_\_${value}\_\_`);
      expect(output).not.toContain(`__${value}__`);
    }
    expect(output).toContain(String.raw`in src/\*`);
    expect(output).toContain('- `__code__`');
  });

  it.each(CASES)('%s keeps them as written without post format', async (_label, formatter) => {
    const output = [...(await compile(formatter, BLOCKS, true)).values()].join('\n');

    for (const value of VALUES) {
      expect(output).toContain(`__${value}__`);
    }
    expect(output).not.toContain(String.raw`\_`);
  });
});

describe('Markdown characters in cursor commands', () => {
  const BLOCKS = '@shortcuts { "/x": "do __x__ in src/*, not `__y__`" }';

  it.each([undefined, 'legacy', 'agents-md'])('%s escapes them', async (version) => {
    const formatter = { name: 'cursor', config: { version } } as FormatterEntry;

    const output = [...(await compile(formatter, BLOCKS)).values()].join('\n');
    const verbatim = [...(await compile(formatter, BLOCKS, true)).values()].join('\n');

    expect(output).toContain(String.raw`/x - do \_\_x\_\_ in src/\*, not ` + '`__y__`');
    expect(verbatim).toContain('/x - do __x__ in src/*, not `__y__`');
  });
});
