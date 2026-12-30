import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blockBodyToContent } from '@promptscript/core';
import { discoverNativeContent } from '../auto-discovery.js';
import { Resolver } from '../resolver.js';
import { commandValueFromFile, parseMarkdownFrontmatter, parseSkillMd } from '../skills.js';

const BODY = '    pnpm a\n    pnpm b\n\nText.';
const FRONTMATTER = '---\nname: deploy\ndescription: Deploy it\n---\n';
const SKILL = `${FRONTMATTER}\n\n${BODY}\n`;

describe('indent of the first line of a Markdown body', () => {
  it.each([
    ['a skill', SKILL, BODY],
    ['a skill with the body directly below', `${FRONTMATTER}${BODY}\n`, BODY],
    ['a skill without frontmatter', `${BODY}\n`, BODY],
    ['a skill with a byte order mark', `\uFEFF${BODY}\n`, BODY],
    ['a skill with CRLF endings', SKILL.replaceAll('\n', '\r\n'), BODY.replaceAll('\n', '\r\n')],
    ['plain text', `${FRONTMATTER}\n  One line.  \n`, 'One line.'],
  ])('reads %s', (_name, source, expected) => {
    expect(parseSkillMd(source).content).toBe(expected);
  });

  it('is kept for a command file, with the location of the body', () => {
    const withFields = commandValueFromFile(`---\ndescription: Go\n---\n\n${BODY}\n`, 'go.md');
    const plain = commandValueFromFile(`${BODY}\n`, 'go.md');

    expect(withFields).toMatchObject({ content: { value: BODY, loc: { line: 5, column: 1 } } });
    expect(plain).toMatchObject({ value: BODY, loc: { line: 1, column: 1 } });
  });

  it('is kept when the frontmatter is not valid YAML', () => {
    const parsed = parseMarkdownFrontmatter(`---\ndescription: a: b\n---\n\n${BODY}\n`, 'go.md');

    expect(parsed?.body).toBe(BODY);
  });

  describe('in a project', () => {
    let dir: string;

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'prs-body-indent-'));
    });

    afterEach(async () => {
      await rm(dir, { recursive: true, force: true });
    });

    async function resolveBlock(name: string, source: string): Promise<unknown> {
      const file = join(dir, 'project.prs');
      await writeFile(file, `@meta { id: "t" syntax: "1.5.0" }\n${source}\n`);
      const resolver = new Resolver({ registryPath: dir, localPath: dir, cache: false });
      const { canonicalAst, errors } = await resolver.resolve(file);
      expect(errors).toEqual([]);
      const block = canonicalAst?.blocks.find((candidate) => candidate.name === name);
      return block && blockBodyToContent(block.body);
    }

    it('is kept for an imported skill file', async () => {
      await writeFile(join(dir, 'deploy.md'), SKILL);

      expect(await resolveBlock('skills', '@use ./deploy.md')).toMatchObject({
        properties: { deploy: { content: { value: BODY } } },
      });
    });

    it('is kept for a native skill directory', async () => {
      await mkdir(join(dir, 'skills', 'deploy'), { recursive: true });
      await writeFile(join(dir, 'skills', 'deploy', 'SKILL.md'), SKILL);

      expect(
        await resolveBlock('skills', '@skills {\n  deploy: { description: "Deploy it" }\n}')
      ).toMatchObject({ properties: { deploy: { content: { value: BODY } } } });
    });

    it('is kept for a discovered context file', async () => {
      await mkdir(join(dir, 'lib'));
      await writeFile(join(dir, 'lib', 'CLAUDE.md'), `\n${BODY}\n`);

      const ast = await discoverNativeContent(join(dir, 'lib'));

      expect(ast?.blocks[0]).toMatchObject({
        name: 'context',
        content: { value: BODY, loc: { line: 2, column: 1 } },
      });
    });
  });
});
