import { describe, expect, it } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const BASE = `@standards {
  testing: ["Use Jest", "Cover 80%"]
  code: ["Strict mode"]
  style: "tabs"
}
`;
const OVER = '@inherit ./base\n@override standards.style { "new" }\n';
const MID = '@standards { code: ["From mid"] }\n';

/** The steps and the place of each entry. The first line of a file is its `@meta`. */
async function resolveSteps(project: string, syntax: string): Promise<Record<string, string[]>> {
  const files = { 'base.prs': BASE, 'mid.prs': MID, 'over.prs': OVER, 'project.prs': project };
  const fs = new VirtualFileSystem(
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [
        name,
        `@meta { id: "t" syntax: "${syntax}" }\n${text}`,
      ])
    )
  );
  const { errors, provenance } = await new BrowserResolver({ fs }).resolve('project.prs');
  expect(errors).toEqual([]);
  return Object.fromEntries(
    provenance.entries.map(({ path, source, history }) => [
      path,
      [
        `${source.file}:${source.line}`,
        ...history.map(({ operation, action, source: { file, line }, removed }) =>
          [`${operation} ${action} ${file}:${line}`, ...(removed ? [removed.path] : [])].join(' - ')
        ),
      ],
    ])
  );
}

describe('the history of a value in the playground', () => {
  it.each(['1.4.0', '1.6.0'])('has the steps of its own statements, syntax %s', async (syntax) => {
    const steps = await resolveSteps(
      `@inherit ./base
@use ./mid
@extend standards {
  testing!: ["Use Vitest"]
  code: ["No any"]
}
`,
      syntax
    );

    expect(steps['standards.testing']!.slice(-2)).toEqual([
      'extend removed project.prs:5 - standards.testing[0]',
      'extend removed project.prs:5 - standards.testing[1]',
    ]);
    expect(steps['standards.testing']).toContain('extend replaced project.prs:5');
    expect(steps['standards.code']).toContain('extend appended project.prs:6');
    const items = [0, 1, 2].map((index) => steps[`standards.code[${index}]`]!);
    expect(items.find(([source]) => source === 'base.prs:4')).toEqual([
      'base.prs:4',
      'inherit selected project.prs:2',
      'declaration selected base.prs:4',
    ]);
    expect(items.find(([source]) => source === 'mid.prs:2')).toEqual([
      'mid.prs:2',
      'use selected project.prs:3',
      'declaration selected mid.prs:2',
    ]);
  });

  it('is in the order of the statements, with the place of an @override', async () => {
    const steps = await resolveSteps(
      `@inherit ./base
@extend standards { code: ["first"] }
@use ./mid
@override standards.style { "spaces" }
@standards { code: "none" }
`,
      '1.6.0'
    );

    expect(steps['standards.style']).toEqual([
      'project.prs:5',
      'inherit selected project.prs:2',
      'declaration selected base.prs:5',
      'override replaced project.prs:5',
    ]);
    expect(steps['standards.code']!.slice(1)).toEqual([
      'inherit selected project.prs:2',
      'declaration selected base.prs:4',
      'extend appended project.prs:3',
      'use selected project.prs:4',
      'declaration selected mid.prs:2',
      'declaration selected project.prs:6',
      ...[0, 1, 2].map((index) => `declaration removed project.prs:6 - standards.code[${index}]`),
    ]);
  });

  it('names what a block takes away up to syntax 1.5', async () => {
    const steps = await resolveSteps('@inherit ./base\n@standards { code: "none" }\n', '1.4.0');

    expect(steps['standards.code']!.at(-1)).toBe(
      'declaration removed project.prs:3 - standards.code[0]'
    );
  });

  it.each([
    ['@inherit ./base\n@use ./over\n', 'over.prs:3'],
    ['@use ./base\n@use ./over\n', 'over.prs:3'],
  ])('has the place of the imported value which is left: %j', async (project, place) => {
    const steps = await resolveSteps(project, '1.6.0');

    expect(steps['standards.style']![0]).toBe(place);
  });

  it('has the declaration of a block next to its later @override', async () => {
    const steps = await resolveSteps(
      '@standards { style: "old" }\n@override standards { style: "new" }\n',
      '1.6.0'
    );

    expect(steps['standards']!.slice(1, 3)).toEqual([
      'declaration selected project.prs:2',
      'override replaced project.prs:3',
    ]);
  });
});
