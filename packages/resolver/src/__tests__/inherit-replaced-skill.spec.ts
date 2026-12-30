import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';

const CLOSED = 'disable-model-invocation: true\nuser-invocable: false\n';
const OPEN = 'disable-model-invocation: false\nuser-invocable: true\n';
const USE = '@use @core/lib\n';
const INHERIT = '@inherit @team/base\n';

const skillFile = (frontmatter: string, body = 'Body'): string =>
  `---\nname: x\ndescription: ${body}\n${frontmatter}---\n\n${body} text.\n`;

// Below 1.5.0 the statements are not applied in order, so both orders are the duplicate error
describe.each(['1.5.0', '1.7.0'])('a skill of @use and a later @inherit, syntax %s', (syntax) => {
  let root: string;

  const meta = (id: string): string => `@meta { id: "${id}" syntax: "${syntax}" }\n`;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-inherit-skill-'));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  async function resolveProject(files: Record<string, string>) {
    const all: Record<string, string> = {
      '@core/x/SKILL.md': skillFile(CLOSED),
      '@core/lib.prs': meta('lib') + '@use ./x/SKILL.md\n',
      '@team/base.prs': meta('base') + '@use ./x/SKILL.md\n',
      'project.prs': meta('p') + USE + INHERIT,
      ...files,
    };
    for (const [name, text] of Object.entries(all)) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), text);
    }
    const resolver = new Resolver({ registryPath: root, localPath: root });
    const { ast, errors } = await resolver.resolve(join(root, 'project.prs'));
    const content = ast?.blocks.find((block) => block.name === 'skills')?.content;
    const skill = (content && 'properties' in content ? content.properties['x'] : undefined) as
      Record<string, unknown> | undefined;
    return { messages: errors.map(({ message }) => message), skill };
  }

  const sealed = (seal: string): string =>
    meta('lib') + `@use ./x/SKILL.md\n@skills { x: { sealed: ${seal} } }\n`;

  it.each([
    ['other text', skillFile(CLOSED, 'Other')],
    ['other flags only', skillFile(OPEN)],
    ['no flags', skillFile('')],
    ['the same text in another layer', skillFile(CLOSED)],
  ])('is an error for another SKILL.md with %s', async (_what, other) => {
    const { messages } = await resolveProject({ '@team/x/SKILL.md': other });

    expect(messages).toEqual(["Duplicate skill name(s) detected when inheriting '@team/base': x"]);
  });

  it.each<[string, Record<string, string>]>([
    ['the same file on two ways', { '@team/base.prs': meta('base') + '@use @core/x/SKILL.md\n' }],
    [
      'two equal skills of one layer',
      {
        '@core/copy/SKILL.md': skillFile(CLOSED),
        '@team/base.prs': meta('base') + '@use @core/copy/SKILL.md\n',
      },
    ],
  ])('is allowed for %s', async (_what, files) => {
    const { messages } = await resolveProject(files);

    expect(messages).toEqual([]);
  });

  it.each(['true', '["userInvocable", "disableModelInvocation"]'])(
    'keeps the flags of a seal %s when only they differ',
    async (seal) => {
      const { messages } = await resolveProject({
        '@core/lib.prs': sealed(seal),
        '@team/x/SKILL.md': skillFile(''),
      });

      expect(messages).toEqual(
        expect.arrayContaining([
          expect.stringContaining("Cannot change sealed property 'userInvocable'"),
          expect.stringContaining("Cannot change sealed property 'disableModelInvocation'"),
        ])
      );
    }
  );

  it('accepts a .prs skill which writes a sealed flag with the value of the file', async () => {
    const { messages } = await resolveProject({
      '@core/lib.prs': sealed('["userInvocable"]'),
      '@team/base.prs': meta('base') + '@skills { x: { userInvocable: false } }\n',
    });

    expect(messages).toEqual([]);
  });

  describe('a base which uses the same lib and extends the skill', () => {
    const base = (): string =>
      meta('base') + '@use @core/lib\n@extend skills.x { description: "Team" }\n';

    it('is an error when the project uses the lib too', async () => {
      const { messages } = await resolveProject({ '@team/base.prs': base() });

      expect(messages).toEqual([
        "Duplicate skill name(s) detected when inheriting '@team/base': x",
      ]);
    });

    it('works when the project only inherits the base', async () => {
      const { messages, skill } = await resolveProject({
        '@team/base.prs': base(),
        'project.prs': meta('p') + INHERIT,
      });

      expect(messages).toEqual([]);
      expect(skill?.['description']).toBe('Team');
    });
  });

  it('leaves a skill alone which only the project has', async () => {
    const { messages } = await resolveProject({
      '@team/base.prs':
        meta('base') +
        '@identity { """Base.""" }\n' +
        '@skills { y: { description: "Y" content: """Y.""" } z: "a text" }\n',
    });

    expect(messages).toEqual([]);
  });
});
