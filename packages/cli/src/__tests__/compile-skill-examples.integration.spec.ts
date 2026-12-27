import { describe, expect, it } from 'vitest';
import {
  compile,
  enterDirectory,
  expectSettled,
  read,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const SKILL = '.agents/skills/review/SKILL.md';
const LONG = 'A long description which Prettier wraps to more lines than one, word after word';

useCompileHooks();

describe('examples of a skill file which is its own source', () => {
  it.each([
    ['emphasis with stars', 'Use *it* here'],
    ['emphasis with underscores', 'Use __it__ here'],
    ['a list marker', '1) first'],
    ['a long line', LONG],
  ])('should stay once with Prettier on and %s', async (_name, description) => {
    await enterDirectory();
    await write(
      'promptscript.yaml',
      "id: t\nsyntax: '1.6.0'\ntargets:\n  - codex\n  - claude\nincludePromptScriptSkill: false\n" +
        'formatting:\n  proseWrap: always\n  printWidth: 60\noutput:\n  markers: none\n'
    );
    await write(
      '.promptscript/project.prs',
      '@meta { id: "t" syntax: "1.6.0" }\n@skills { review: { description: "R" content: """Body.""" ' +
        `examples: { basic: { input: "a" output: "b" description: "${description}" } } } }\n`
    );
    await write(SKILL, '---\nname: review\ndescription: R\n---\n\nOwn text.\n');

    expect(await compile({ force: true })).toBeUndefined();
    const first = await read(SKILL);
    await expectSettled();

    expect(await read(SKILL)).toBe(first);
    expect(first.match(/^## Examples$/gm)).toHaveLength(1);
  });
});
