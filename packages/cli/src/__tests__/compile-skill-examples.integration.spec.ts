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
const CLAUDE = '.claude/skills/review/SKILL.md';
const OWN = '---\nname: review\ndescription: R\n---\n\nOwn text.\n';
const LONG = 'A long description which Prettier wraps to more lines than one, word after word';

useCompileHooks();

describe('examples of a skill file which is its own source', () => {
  it.each([
    ['emphasis with stars', 'Use *it* here'],
    ['emphasis with underscores', 'Use __it__ here'],
    ['a list marker', '1) first'],
    ['a long line', LONG],
  ])(
    'should leave the file as it is and be once in the others with Prettier on and %s',
    async (_name, description) => {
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
      await write(SKILL, OWN);

      expect(await compile({ force: true })).toBeUndefined();
      const first = await read(CLAUDE);
      await expectSettled();

      expect(await read(SKILL)).toBe(OWN);
      expect(await read(CLAUDE)).toBe(first);
      expect(first.match(/^## Examples$/gm)).toHaveLength(1);
      expect(first).toMatch(/\*\*Input:\*\*\s+```\s+a\s+```\s+\*\*Output:\*\*\s+```\s+b\s+```/);
    }
  );
});
