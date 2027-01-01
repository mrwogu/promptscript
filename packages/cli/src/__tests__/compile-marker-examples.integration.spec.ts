import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  enterDirectory,
  expectSettled,
  read,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const MARKER = '<!-- PromptScript static | source: a.prs | target: claude - do not edit -->';
const EXAMPLE = `\`\`\`\n${MARKER}\n\`\`\`\n`;

async function project(): Promise<void> {
  await enterDirectory();
  await write('promptscript.yaml', "id: t\nsyntax: '1.8.0'\ntargets:\n  - claude\n");
  await write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.8.0" }\n\n@identity {\n  """\n  Dev.\n  """\n}\n'
  );
}

describe('a file of the user which mentions the marker', () => {
  useCompileHooks();

  it('is compiled as a skill, a command and an agent', async () => {
    await project();
    await write(
      '.promptscript/skills/demo/SKILL.md',
      `---\ndescription: Shows it.\n---\n${EXAMPLE}`
    );
    await write('.promptscript/commands/header.md', `The header of a file:\n${EXAMPLE}`);
    await write('.promptscript/agents/writer.md', `---\ndescription: Knows it.\n---\n${EXAMPLE}`);

    await expectSettled();

    for (const path of ['skills/demo/SKILL.md', 'commands/header.md', 'agents/writer.md']) {
      expect(await read(`.claude/${path}`), path).toContain(MARKER);
    }
  });

  it.each([
    ['a comment at the top', `${MARKER}\n\nOld.\n`],
    ['a comment below a title', `# Old\n\n${MARKER}\n`],
    ['a comment below a frontmatter', `---\ndescription: Old.\n---\n\n${MARKER}\n`],
    [
      'a key of a frontmatter',
      '---\n# promptscript-generated: 2026-03-01T10:00:00.000Z\ndescription: Old.\n---\n\nOld.\n',
    ],
  ])('is not a file with %s, which is left out', async (_name, content) => {
    await project();
    await write('.promptscript/commands/old.md', content);

    await expectSettled();

    expect(existsSync('.claude/commands/old.md')).toBe(false);
  });
});
