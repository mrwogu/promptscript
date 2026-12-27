import { describe, expect, it } from 'vitest';
import type { PromptScriptConfig } from '@promptscript/core';
import { getSharedSettings } from '../build-profile.js';

const CLAUDE = '.claude/settings.json';
const FACTORY = '.factory/settings.json';

const shared = (config: object, build?: string, output?: string): string[] => [
  ...getSharedSettings(config as PromptScriptConfig, build, output),
];

describe('getSharedSettings', () => {
  it.each([
    ['no builds', { targets: ['claude'] }, undefined, []],
    ['one build without top-level targets', { builds: { a: { targets: ['claude'] } } }, 'a', []],
    ['the top-level targets', { targets: ['claude'], builds: { a: {} } }, 'a', [CLAUDE]],
    [
      'a build beside the top-level targets',
      { targets: ['claude'], builds: { a: {} } },
      undefined,
      [CLAUDE],
    ],
    [
      'another build with factory',
      { builds: { a: {}, b: { targets: ['factory'] } } },
      'a',
      [FACTORY],
    ],
    ['another build with grok', { builds: { a: {}, b: { targets: ['grok'] } } }, 'a', [CLAUDE]],
    ['another build with another tool', { builds: { a: {}, b: { targets: ['cursor'] } } }, 'a', []],
    [
      'another build whose targets cannot be read',
      { builds: { a: {}, b: { targets: [1] } } },
      'a',
      [CLAUDE, FACTORY],
    ],
    [
      'another build in its own folder',
      { builds: { a: {}, b: { targets: ['claude'], output: 'b' } } },
      'a',
      [],
    ],
    [
      'another build in the same folder',
      { output: { baseDir: 'b' }, builds: { a: {}, b: { targets: ['claude'], output: './b/' } } },
      'a',
      [CLAUDE],
    ],
  ])('should look at %s', (_name, config, build, expected) => {
    expect(shared(config, build)).toEqual(expected);
  });

  it('should take the folder of --output for every build', () => {
    const config = { builds: { a: {}, b: { targets: ['claude'], output: 'b' } } };

    expect(shared(config, 'a', '/tmp/out')).toEqual([CLAUDE]);
  });
});
