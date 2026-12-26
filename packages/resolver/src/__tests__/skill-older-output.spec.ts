import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from '@promptscript/parser';
import { resolveNativeSkills } from '../skills.js';

const SOURCE = `@meta { id: "p" syntax: "1.6.0" }
@skills {
  review: {
    description: "Reviews code"
    content: """
      Body.
    """
    examples: { basic: { input: "a" output: "b" description: "First" } }
  }
}
`;

const EXAMPLES = `## Examples

### Example: basic

First

**Input:**

\`\`\`
a
\`\`\`

**Output:**

\`\`\`
b
\`\`\``;

const skillMd = (body: string, frontmatter = 'name: review\ndescription: Reviews code'): string =>
  `---\n${frontmatter}\n---\n\n${body}\n`;

describe('a SKILL.md which an older version wrote', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-older-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function isSource(
    content: string,
    { listed = true, beside }: { listed?: boolean; beside?: string } = {}
  ): Promise<boolean> {
    const file = join(root, '.agents/skills/review/SKILL.md');
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
    if (beside) await writeFile(join(dirname(file), beside), 'x');
    const read: string[] = [];
    const project = join(root, '.promptscript/project.prs');
    const { ast } = parse(SOURCE, { filename: project });

    await resolveNativeSkills(ast!, join(root, 'registry'), project, dirname(project), {
      universalDir: '.agents',
      isOlderOutput: () => listed,
      onSkillSource: (path) => read.push(path),
    });

    return read.length > 0;
  }

  it.each([
    ['no examples', 'Body.'],
    ['one copy', `Body.\n\n${EXAMPLES}`],
    ['several copies', `Body.\n\n${EXAMPLES}\n\n${EXAMPLES}\n\n${EXAMPLES}`],
    ['CRLF line ends', `Body.\n\n${EXAMPLES}`.replaceAll('\n', '\r\n')],
  ])('should be no source with %s', async (_, body) => {
    expect(await isSource(skillMd(body))).toBe(false);
  });

  it.each([
    ['text of the user after the examples', skillMd(`Body.\n\n${EXAMPLES}\n\nMy own note.`)],
    ['an edited content', skillMd(`Body, edited.\n\n${EXAMPLES}`)],
    ['an example which the .prs file does not have', skillMd('Body.\n\n### Example: mine')],
    ['another description', skillMd('Body.', 'name: review\ndescription: Mine')],
    ['another name', skillMd('Body.', 'name: other\ndescription: Reviews code')],
    [
      'another frontmatter key',
      skillMd('Body.', 'name: review\ndescription: Reviews code\nlicense: MIT'),
    ],
  ])('should stay a source with %s', async (_, content) => {
    expect(await isSource(content)).toBe(true);
  });

  it('should stay a source when the manifest does not list it so', async () => {
    expect(await isSource(skillMd(`Body.\n\n${EXAMPLES}`), { listed: false })).toBe(true);
  });

  it('should stay a source with another file beside it', async () => {
    expect(await isSource(skillMd('Body.'), { beside: 'notes.md' })).toBe(true);
  });
});
