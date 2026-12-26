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

      - a
        - nested

      \`\`\`python
      if x:
          y()
      \`\`\`
    """
    examples: { basic: { input: "a" output: "b" description: "First" } }
  }
}
`;

const BODY = `Body.

- a
  - nested

\`\`\`python
if x:
    y()
\`\`\``;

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
    ['no examples', BODY],
    ['one copy', `${BODY}\n\n${EXAMPLES}`],
    ['several copies', `${BODY}\n\n${EXAMPLES}\n\n${EXAMPLES}\n\n${EXAMPLES}`],
    ['CRLF line ends', `${BODY}\n\n${EXAMPLES}`.replaceAll('\n', '\r\n')],
  ])('should be no source with %s', async (_, body) => {
    expect(await isSource(skillMd(body))).toBe(false);
  });

  const grown = `${BODY}\n\n${EXAMPLES}`;

  it.each([
    ['a list item moved to the left', skillMd(grown.replace('  - nested', '- nested'))],
    ['other indentation in a code block', skillMd(grown.replace('    y()', '  y()'))],
    ['a line of an example as an own rule after them', skillMd(`${grown}\n\nb`)],
    ['a line of an example before the examples', skillMd(`${BODY}\n\nFirst\n\n${EXAMPLES}`)],
    ['an empty fence at the end', skillMd(`${grown}\n\n\`\`\`\n\`\`\``)],
    ['a part of a copy', skillMd(`${grown}\n\n## Examples`)],
    [
      'a comment line in the frontmatter',
      skillMd(grown, '# mine\nname: review\ndescription: Reviews code'),
    ],
    [
      'a comment behind the description',
      skillMd(grown, 'name: review\ndescription: Reviews code # mine'),
    ],
    ['a quoted key', skillMd(grown, 'name: review\ndescription: Reviews code\n"license": MIT')],
    ['text of the user after the examples', skillMd(`${BODY}\n\n${EXAMPLES}\n\nMy own note.`)],
    ['an edited content', skillMd(grown.replace('Body.', 'Body, edited.'))],
    ['an example which the .prs file does not have', skillMd(`${BODY}\n\n### Example: mine`)],
    ['another description', skillMd(BODY, 'name: review\ndescription: Mine')],
    ['another name', skillMd(BODY, 'name: other\ndescription: Reviews code')],
    [
      'another frontmatter key',
      skillMd(BODY, 'name: review\ndescription: Reviews code\nlicense: MIT'),
    ],
  ])('should stay a source with %s', async (_, content) => {
    expect(await isSource(content)).toBe(true);
  });

  it('should stay a source when the manifest does not list it so', async () => {
    expect(await isSource(skillMd(`${BODY}\n\n${EXAMPLES}`), { listed: false })).toBe(true);
  });

  it('should stay a source with another file beside it', async () => {
    expect(await isSource(skillMd(BODY), { beside: 'notes.md' })).toBe(true);
  });

  it('should be no source with a .DS_Store beside it', async () => {
    expect(await isSource(skillMd(BODY), { beside: '.DS_Store' })).toBe(false);
  });
});
