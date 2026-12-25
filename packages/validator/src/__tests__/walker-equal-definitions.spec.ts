import { describe, expect, it } from 'vitest';
import { EQUAL_DEFINITIONS_KEY, type Program, type Value } from '@promptscript/core';
import { reportableMatches, reportedPlace } from '../import-exclusions.js';
import { walkText, type WalkTextOptions } from '../walker.js';

const at = (file: string): Program['loc'] => ({ file, line: 1, column: 1, offset: 0 });

const copies = [{ files: ['one.prs'], places: [at('two.prs')] }];

/** Each text of a walk, with whether it came with equal definitions. */
function walked(content: Program['blocks'][number]['content'], options: WalkTextOptions): string[] {
  const loc = at('one.prs');
  const program: Program = {
    type: 'Program',
    uses: [],
    extends: [],
    loc,
    blocks: [{ type: 'Block', name: 'skills', content, loc }],
  };
  const texts: string[] = [];
  walkText(program, (text, _loc, _inDefault, given) => texts.push(given ? `${text}+` : text), {
    ...options,
  });
  return texts;
}

const skills: Program['blocks'][number]['content'] = {
  type: 'ObjectContent',
  properties: {
    a: { content: 'a', [EQUAL_DEFINITIONS_KEY]: copies as unknown as Value },
    b: { content: 'b' },
  },
  loc: at('one.prs'),
};

describe('walkText and equal definitions of a skill', () => {
  it('names them with the texts of their skill only, when asked', () => {
    expect(walked(skills, { equalDefinitions: true })).toEqual(['b', 'a+']);
  });

  it('names none otherwise', () => {
    expect(walked(skills, {})).toEqual(['a', 'b']);
  });

  it('walks a @skills block which is a text', () => {
    const text = { type: 'TextContent' as const, value: 't', loc: at('one.prs') };

    expect(walked(text, { equalDefinitions: true })).toEqual(['t']);
  });
});

describe('an exclude and equal definitions', () => {
  const rule = { name: 'blocked-patterns', id: 'PS005' };
  const excluding = (...names: string[]) => ({
    ignoreHashes: true,
    excludes: names.map((name) => ({ import: name, rules: ['PS005'] })),
    importRoots: names.map((name) => ({ import: name, path: `/${name}`, commit: 'c' })),
  });
  const kept = at('/kept/s.prs');
  const other = at('/other/s.prs');
  const group = [{ files: [kept.file], places: [other] }];

  it.each([
    ['nothing', [], true, kept],
    ['the kept file', ['kept'], true, other],
    ['the other file', ['other'], true, kept],
    ['both files', ['kept', 'other'], false, kept],
  ])('with an exclude of %s', (_name, excluded, reports, place) => {
    const config = excluding(...excluded);

    expect(reportableMatches(rule, 't', kept, config, group) !== undefined).toBe(reports);
    expect(reportedPlace(rule, kept, config, group)).toEqual(place);
  });

  it.each([
    ['all places', ['added', 'other'], false],
    ['not all places', ['added'], true],
  ])('covers a file which no record lists only with %s excluded', (_name, excluded, reports) => {
    const config = excluding(...excluded);
    const added = at('/added/s.prs');

    expect(reportableMatches(rule, 't', added, config, group) !== undefined).toBe(reports);
    expect(reportedPlace(rule, added, config, group)).toEqual(reports ? other : added);
  });
});
