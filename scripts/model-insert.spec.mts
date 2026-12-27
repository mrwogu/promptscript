import { describe, expect, it } from 'vitest';
import type { ModelDriftCandidate } from '../packages/core/src/model-drift.js';
import type { ModelProfile } from '../packages/core/src/types/models.js';
import { draftReleases, insertFamilyEntry } from './model-insert.mjs';

const NEW = "  claude('opus', '9', {}),";

function insert(entries: string[]): string[] {
  const source = ['const PROFILES = [', ...entries, '];'].join('\n');
  return insertFamilyEntry(source, 'anthropic', 'claude-opus', NEW).split('\n').slice(1, -1);
}

describe('insertFamilyEntry', () => {
  it.each([
    ['one line', ["  claude('opus', '4', { pricing: usd(5, 25) }),"]],
    [
      'several lines with calls inside',
      ["  claude('opus', '4', {", '    pricing: usd(5, 25),', '  }),'],
    ],
    [
      'a parenthesis in a string',
      ["  claude('opus', '4', {", "    displayName: 'Opus :)',", '  }),'],
    ],
    ['a parenthesis in a comment', ["  claude('opus', '4', {", '    // until 2027)', '  }),']],
  ])('inserts after an entry of %s', (_name, entry) => {
    const next = "  claude('sonnet', '4', {}),";

    expect(insert([...entry, next])).toEqual([...entry, NEW, next]);
  });

  it('throws for an unknown family', () => {
    expect(() => insert([])).toThrow('no entry for family "claude-opus"');
  });

  it('throws when the entry never ends', () => {
    expect(() =>
      insertFamilyEntry("claude('opus', '4', {", 'anthropic', 'claude-opus', NEW)
    ).toThrow('no end found');
  });
});

describe('draftReleases', () => {
  const profile = (line: string, version: string, successor?: string): ModelProfile => ({
    id: `claude-${line}-${version}`,
    provider: 'anthropic',
    family: `claude-${line}`,
    version,
    displayName: `Claude ${line} ${version}`,
    apiId: `claude-${line}-${version}`,
    aliases: [],
    status: successor === undefined ? 'current' : 'legacy',
    successor,
    targets: {},
  });
  const candidate = (line: string, version: string, releaseDate: string): ModelDriftCandidate => ({
    provider: 'anthropic',
    family: `claude-${line}`,
    version,
    id: `claude-${line}-${version}`,
    displayName: `Claude ${line} ${version}`,
    releaseDate,
  });
  const draft = (entries: string[], candidates: ModelDriftCandidate[]): string[] =>
    draftReleases(
      entries.join('\n'),
      candidates,
      [profile('opus', '8', 'claude-opus-9'), profile('opus', '9'), profile('haiku', '9')],
      '2026-12-26'
    ).split('\n');
  const OLD = "claude('opus', '8', { successor: 'claude-opus-9' }),";
  const HAIKU = "claude('haiku', '9', {}),";

  it.each([
    ["claude('opus', '9'),", "claude('opus', '9', { successor: 'claude-opus-10' }),"],
    [
      "claude('opus', '9', { pricing: usd(5, 25) }),",
      "claude('opus', '9', { successor: 'claude-opus-10', pricing: usd(5, 25) }),",
    ],
  ])('chains two releases of one family after %s', (last, displaced) => {
    // OpenRouter can list the newer release first
    const drafted = draft(
      [OLD, last, HAIKU],
      [candidate('opus', '11', '2026-12-01'), candidate('opus', '10', '2026-12-02')]
    );

    expect(drafted).toEqual([
      OLD,
      displaced,
      "  claude('opus', '10', { successor: 'claude-opus-11',",
      "    releaseDate: '2026-12-02',",
      '  }),',
      "  claude('opus', '11', {",
      "    releaseDate: '2026-12-01',",
      '  }),',
      HAIKU,
    ]);
  });

  it('keeps the families apart', () => {
    const drafted = draft(
      ["claude('opus', '9', {}),", HAIKU],
      [candidate('opus', '10', '2026-12-01'), candidate('haiku', '10', '2026-12-02')]
    );

    expect(drafted.filter((line) => line.includes('successor'))).toEqual([
      "claude('opus', '9', { successor: 'claude-opus-10',}),",
      "claude('haiku', '9', { successor: 'claude-haiku-10',}),",
    ]);
  });

  it.each([
    ['copies rejectsSampling to each new release', true, ['10', '11']],
    ['leaves rejectsSampling out when the last release has none', undefined, []],
  ])('%s', (_name, rejectsSampling, expected) => {
    const drafted = draftReleases(
      "claude('opus', '9', {}),",
      [candidate('opus', '10', '2026-12-01'), candidate('opus', '11', '2026-12-02')],
      // The release before the last one has the other value
      [
        {
          ...profile('opus', '8', 'claude-opus-9'),
          rejectsSampling: rejectsSampling ? undefined : true,
        },
        { ...profile('opus', '9'), rejectsSampling },
      ],
      '2026-12-26'
    );

    const entries = drafted
      .split("claude('opus', ")
      .filter((text) => text.includes('rejectsSampling: true,'));
    expect(entries.map((text) => text.slice(1, 3))).toEqual(expected);
  });

  it('throws when the displaced release has no entry', () => {
    expect(() => draft([OLD, HAIKU], [candidate('opus', '10', '2026-12-01')])).toThrow(
      'no entry found for claude-opus-9'
    );
  });
});
