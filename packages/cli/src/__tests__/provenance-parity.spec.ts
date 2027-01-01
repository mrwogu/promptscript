/** The CLI and the playground tell the same history for the same files. */
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProvenanceTrace } from '@promptscript/core';
import { BrowserResolver, VirtualFileSystem } from '@promptscript/browser-compiler';
import { Resolver } from '@promptscript/resolver';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const BASE = `@identity { """You help.""" }
@standards {
  code: ["Strict mode", "No any", "Strict mode"]
  testing: ["Use Jest"]
  style: "tabs"
  review: { by: "team" steps: ["read", "run"] }
}
@restrictions {
  - "Never share secrets"
}
@skills {
  s: { description: "d" content: "x" references: ["./a.md", "./b.md"] allowedTools: ["Read"] }
}
`;
const MID = `@standards { code: ["From mid", "No any"] testing: ["mid"] style: "tabs" review: { by: "team" } }
@identity { """Mid.""" }
`;
const OVER = `@inherit ./base
@override standards.style { "new" }
`;
const DOCS = { 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' };

/** Each kind of statement which changes a value, and `!` where a field can have it. */
const STATEMENTS: Record<string, string> = {
  block: '@standards { code: ["Own", "Strict mode"] style: "spaces" }',
  'block of another shape': '@standards { code: "none" }',
  'block with equal values': '@standards { style: "tabs" review: { by: "team" } }',
  import: '@use ./mid',
  'import of the base again': '@use ./base(exclude: ["skills"])',
  'import which changes the base': '@use ./over(exclude: ["skills"])',
  'import with only': '@use ./mid(only: ["identity"]) as other',
  extend: '@extend standards { code: ["More"] review: { steps: ["fix"] } }',
  'extend with !': '@extend standards { testing!: ["Use Vitest"] code: ["More"] }',
  'extend of a list': '@extend standards.code {\n  - "Dash"\n}',
  'extend of a text': '@extend identity { """More.""" }',
  'extend of restrictions': '@extend restrictions {\n  - "Never guess"\n}',
  override: '@override standards.style { "spaces" }',
  'override of a list': '@override standards.code {\n  - "No any"\n  - "Only"\n}',
  'override of a block': '@override standards { style: "none" }',
  'extend of a skill text': '@extend skills.s { description: "z" }',
  'extend of skill lists': '@extend skills.s { references: ["./c.md"] allowedTools: ["Bash"] }',
  'removed reference': '@extend skills.s { references: ["!./a.md", "./c.md"] }',
  'override of a skill field': '@override skills.s.references { ["./b.md"] }',
};
const NAMES = Object.keys(STATEMENTS);
// Older syntax has no @override, and up to 1.4.x the statements have another order
const LEGACY = NAMES.filter(
  (name) => !name.startsWith('override') && name !== 'import which changes the base'
);
const CASES = [
  ...['1.4.0', '1.5.0'].flatMap((syntax) =>
    LEGACY.map((name) => [syntax, name, 'import'] as const)
  ),
  ...NAMES.flatMap((first) => NAMES.map((second) => ['1.6.0', first, second] as const)).filter(
    // The second one has no list any more
    ([, first, second]) => first !== 'override of a block' || second !== 'override of a list'
  ),
];

/** The entries, with the files as names. Only the CLI reads the files of a skill. */
function entriesOf({ entries }: ProvenanceTrace, root = ''): unknown {
  const text = JSON.stringify(entries.filter(({ path }) => !path.startsWith('skills.s.resources')));
  return JSON.parse(text.replaceAll(root && `${root}/`, ''));
}

/** Resolves the files in both ways, compares the history and returns it. */
async function expectSameHistory(
  files: Record<string, string>
): Promise<ProvenanceTrace['entries']> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'promptscript-history-')));
  directories.push(root);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);

  const cli = await new Resolver({
    registryPath: join(root, 'registry'),
    projectRoot: root,
    localPath: root,
  }).resolve(join(root, 'project.prs'));
  const playground = await new BrowserResolver({ fs: new VirtualFileSystem(files) }).resolve(
    'project.prs'
  );

  expect([...cli.errors, ...playground.errors].map(({ message }) => message)).toEqual([]);
  expect(entriesOf(playground.provenance)).toEqual(entriesOf(cli.provenance, root));
  return playground.provenance.entries;
}

describe('the history in the CLI and in the playground', () => {
  it.each(CASES)('is the same, syntax %s: %s, then %s', async (syntax, first, second) => {
    const meta = `@meta { id: "p" syntax: "${syntax}" }\n`;
    const files: Record<string, string> = {
      ...DOCS,
      'base.prs': meta + BASE,
      'mid.prs': meta + MID,
      'over.prs': meta + OVER,
      'project.prs': [`${meta}@inherit ./base`, STATEMENTS[first], STATEMENTS[second], ''].join(
        '\n'
      ),
    };

    await expectSameHistory(files);
  });

  it.each([
    ['@use ./mid as team', '@use ./base', 'agents.reviewer', 'agents.team.reviewer.tools'],
    ['@use ./mid', '@use ./base', 'agents.reviewer', 'agents.reviewer.tools'],
    [
      '@use ./mid as team',
      '@use ./base as core',
      'agents.core.reviewer',
      'agents.team.core.reviewer.tools',
    ],
  ])('names a value taken away the same: %s over %s', async (use, inner, target, removed) => {
    const meta = '@meta { id: "p" syntax: "1.6.0" }';

    const entries = await expectSameHistory({
      'base.prs': `${meta}\n@agents { reviewer: { description: "d" content: "c" tools: ["Read"] } }\n`,
      'mid.prs': `${meta}\n${inner}\n@override ${target} { description: "o" content: "c" }\n`,
      'project.prs': `${meta}\n${use}\n`,
    });

    const paths = entries.flatMap(({ history }) =>
      history.flatMap((step) => (step.removed ? [step.removed.path] : []))
    );
    expect(paths).toContain(removed);
  });

  it('is the same for agents of an import with an alias', async () => {
    const agents = '@agents { reviewer: { description: "same" content: "c" } }';
    const meta = '@meta { id: "p" syntax: "1.6.0" }';

    await expectSameHistory({
      'base.prs': `${meta}\n${agents}\n`,
      'project.prs': `${meta}\n${agents}\n@use ./base as team\n`,
    });
  });
});
