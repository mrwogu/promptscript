/** `prs explain` with a real resolver shows the steps of the value it is asked for. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProvenanceEntry } from '@promptscript/core';
import { explainCommand } from '../commands/explain.js';

const FILES = {
  'base.prs': `@standards {
  testing: ["Use Jest", "Cover 80%"]
  code: ["Strict mode"]
  style: "tabs"
}
`,
  'mid.prs': '@standards { code: ["From mid"] }\n',
  'project.prs': `@inherit ./base
@use ./mid
@extend standards {
  testing!: ["Use Vitest"]
  code: ["No any"]
}
@override standards.style { "spaces" }
@standards { code: ["Own"] }
`,
};

let directory: string;

beforeEach(() => {
  process.exitCode = undefined;
  directory = mkdtempSync(join(tmpdir(), 'promptscript-explain-'));
  mkdirSync(join(directory, '.promptscript'));
  writeFileSync(
    join(directory, 'promptscript.yaml'),
    'id: p\nsyntax: "1.6.0"\ntargets:\n  - claude\n'
  );
  for (const [name, text] of Object.entries(FILES)) {
    writeFileSync(
      join(directory, '.promptscript', name),
      `@meta { id: "p" syntax: "1.6.0" }\n${text}`
    );
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  rmSync(directory, { recursive: true, force: true });
});

async function print(path: string, format: 'json' | 'text'): Promise<string> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await explainCommand(path, { cwd: directory, format });
  expect(process.exitCode).toBeUndefined();
  const printed = log.mock.calls.flat().join('\n');
  log.mockRestore();
  return printed;
}

type Explained = ProvenanceEntry & { value: string };

async function explain(path: string): Promise<Explained[]> {
  return (JSON.parse(await print(path, 'json')) as { entries: Explained[] }).entries;
}

const place = ({ file, line }: ProvenanceEntry['source']): string =>
  `${file.replace('.promptscript/', '')}:${line}`;

const steps = ({ history }: ProvenanceEntry): string[] =>
  history.map(({ operation, action, source }) => `${operation} ${action} ${place(source)}`);

describe('prs explain', () => {
  it('marks only the field with `!` as replaced', async () => {
    const [testing] = await explain('standards.testing');
    const [code] = await explain('standards.code');

    expect(steps(testing!)).toContain('extend replaced project.prs:5');
    expect(steps(code!)).toContain('extend appended project.prs:6');
  });

  it('shows the file of each list item in its own history', async () => {
    const items = (await explain('standards.code')).slice(1);

    const byValue = Object.fromEntries(items.map((item) => [item.value, steps(item)]));
    expect(byValue).toEqual({
      'Strict mode': ['inherit selected project.prs:2', 'declaration selected base.prs:4'],
      'From mid': ['use selected project.prs:3', 'declaration selected mid.prs:2'],
      'No any': ['declaration selected project.prs:6', 'extend appended project.prs:6'],
      Own: ['declaration selected project.prs:9'],
    });
  });

  it('names the items which `!` took away, without the folder of the project', async () => {
    const [testing] = await explain('standards.testing');

    expect(testing!.history.filter(({ action }) => action === 'removed')).toEqual(
      [0, 1].map((index) =>
        expect.objectContaining({
          operation: 'extend',
          strategy: 'replace',
          target: 'standards',
          removed: {
            path: `standards.testing[${index}]`,
            source: expect.objectContaining({ file: '.promptscript/base.prs', line: 3 }),
          },
        })
      )
    );
    expect(await print('standards.testing', 'text')).toContain(
      '    took away standards.testing[0] <- .promptscript/base.prs:3:13'
    );
  });

  it('shows the place of the @override as the source', async () => {
    const [style] = await explain('standards.style');

    expect(style!.value).toBe('spaces');
    expect(place(style!.source)).toBe('project.prs:8');
  });

  it.each([
    ['1.0.0', 'base.prs:2'],
    ['1.3.0', 'base.prs:2'],
    ['1.4.0', 'base.prs:2'],
    ['1.5.0', 'project.prs:3'],
    ['1.6.0', 'project.prs:3'],
  ])('names the file whose value is used when two are equal, %s', async (syntax, used) => {
    const meta = `@meta { id: "p" syntax: "${syntax}" }\n`;
    const block = '@standards { n: 1 m: { t: "a" } }\n';
    writeFileSync(join(directory, '.promptscript', 'base.prs'), `${meta}${block}`);
    writeFileSync(join(directory, '.promptscript', 'project.prs'), `${meta}@use ./base\n${block}`);

    for (const path of ['standards.n', 'standards.m', 'standards.m.t']) {
      const [value] = await explain(path);

      expect(place(value!.source)).toBe(used);
      expect(steps(value!).at(-1)).toBe(`declaration selected ${used}`);
    }
  });

  it('lists the steps in the order of the statements', async () => {
    const [code] = await explain('standards.code');

    const lines = code!.history.map((step) => (step.chain[0]?.source ?? step.source).line);
    expect(lines).toEqual([2, 2, 3, 3, 6, 9]);
  });

  it.each(['json', 'text'] as const)('shows a registry file by its name in %s', async (format) => {
    const registry = mkdtempSync(join(tmpdir(), 'promptscript-registry-'));
    mkdirSync(join(registry, '@org'));
    const meta = '@meta { id: "p" syntax: "1.6.0" }\n';
    writeFileSync(join(registry, '@org', 'base.prs'), `${meta}@standards { code: ["old"] }\n`);
    writeFileSync(
      join(directory, 'promptscript.yaml'),
      `id: p\nsyntax: "1.6.0"\nregistry:\n  path: ${JSON.stringify(registry)}\ntargets:\n  - claude\n`
    );
    writeFileSync(
      join(directory, '.promptscript', 'project.prs'),
      `${meta}@inherit @org/base\n@extend standards { code!: ["new"] }\n`
    );

    const printed = await print('standards.code', format);
    rmSync(registry, { recursive: true, force: true });

    expect(printed).toContain('@org/base');
    expect(printed).not.toContain('promptscript-registry-');
    expect(printed).not.toContain('../');
    if (format === 'json') {
      const [code] = (JSON.parse(printed) as { entries: Explained[] }).entries;
      const removed = code!.history.flatMap((step) => (step.removed ? [step.removed] : []));
      expect(removed.map(({ source }) => source.file)).toEqual(['@org/base']);
    }
  });
});
