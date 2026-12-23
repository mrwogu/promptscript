import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { importContent, importFile } from '../importer.js';
import { importMultipleFiles, type MultiImportResult } from '../multi-importer.js';
import { parseMarkdownSections } from '../parsers/markdown.js';

describe('heading text', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-import-headings-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function importSources(
    sources: Record<string, string>
  ): Promise<{ result: MultiImportResult; output: string }> {
    const paths: string[] = [];
    for (const [name, content] of Object.entries(sources)) {
      const path = join(dir, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
      paths.push(path);
    }
    const result = await importMultipleFiles(paths, { projectName: 'repro' });
    return { result, output: [...result.files.values()].join('\n') };
  }

  const lines = (text: string): string[] => text.split('\n').map((line) => line.trim());

  describe('a heading after a byte order mark', () => {
    const TEXT = "## Don'ts\n\n- Push\n";
    const RULE = '---\nalwaysApply: true\n---\n';
    const SCOPED = '---\nglobs: src/**\napplyTo: src/**\n---\n';

    it.each([
      ['CLAUDE.md', 'CLAUDE.md', `\uFEFF${TEXT}`],
      ['.cursorrules', '.cursorrules', `\uFEFF${TEXT}`],
      ['a file with four marks', 'CLAUDE.md', `${'\uFEFF'.repeat(4)}${TEXT}`],
      ['AGENTS.md', 'AGENTS.md', `\uFEFF${TEXT}`],
      ['the Copilot file', '.github/copilot-instructions.md', `\uFEFF${TEXT}`],
      ['a file with Windows line endings', 'CLAUDE.md', `\uFEFF${TEXT.replaceAll('\n', '\r\n')}`],
      ['a Cursor rule', '.cursor/rules/a.mdc', `\uFEFF${RULE}\n${TEXT}`],
      ['the frontmatter of a rule', '.cursor/rules/a.mdc', `${RULE}\uFEFF${TEXT}`],
      ['a blank line of a rule', '.cursor/rules/a.mdc', `\uFEFF${RULE}\n\uFEFF${TEXT}`],
    ])('is read in %s', async (_name, path, content) => {
      const { result, output } = await importSources({ [path]: content });
      const single = await importFile(join(dir, path));

      expect(result.files.get('restrictions.prs')).toContain('- "Push"');
      expect(single.prsContent).toContain('@restrictions {\n  - "Push"');
      expect(importContent(content.replaceAll('\r\n', '\n'), path).prsContent).toBe(
        single.prsContent
      );
      expect(output + single.prsContent).not.toContain('\uFEFF');
    });

    it.each(['.cursor/rules/a.mdc', '.github/instructions/a.instructions.md'])(
      'gives the scoped rule %s its description',
      async (path) => {
        const { output } = await importSources({ [path]: `${SCOPED}\uFEFF# Web rules\n\nText.\n` });

        expect(output).toContain('description: "Web rules"');
        expect(output).not.toContain('\uFEFF');
      }
    );
  });

  describe('a heading with an indent', () => {
    const RULE = '---\nalwaysApply: true\n---\n\n';
    const indented = (indent: string): string =>
      `${indent}## Don'ts\n\n- Push\n\n---\n\nOther.\n\n${indent}## Commands\n\nRun vitest.\n`;

    describe.each([
      ['a Cursor rule', '.cursor/rules/a.mdc', RULE],
      ['.cursorrules', '.cursorrules', ''],
      ['CLAUDE.md', 'CLAUDE.md', ''],
      ['AGENTS.md', 'AGENTS.md', ''],
      ['the Copilot file', '.github/copilot-instructions.md', ''],
    ])('in %s', (_name, path, start) => {
      it.each([' ', '  ', '   '])('is a heading with "%s"', async (indent) => {
        const { result } = await importSources({ [path]: start + indented(indent) });
        const plain = await importSources({ [path]: start + indented('') });

        expect(result.files.get('restrictions.prs')).toContain('- "Push"');
        expect([...result.files]).toEqual([...plain.result.files]);
        expect(importContent(start + indented(indent), path).prsContent).toBe(
          importContent(start + indented(''), path).prsContent
        );
      });

      it('is code with four spaces', async () => {
        const { result, output } = await importSources({ [path]: start + indented('    ') });

        expect(result.files.has('restrictions.prs')).toBe(false);
        expect(output).toContain("    ## Don'ts");
      });
    });

    it('is a part of the list item that it is in', () => {
      const source = '## Style\n\n- One\n\n  ## Inner\n\n  Text.\n\n ## Commands\n\nRun vitest.\n';

      const sections = parseMarkdownSections(source);

      expect(sections.map(({ heading }) => heading)).toEqual(['Style', 'Commands']);
      expect(sections[0]!.content).toContain('  ## Inner');
    });

    it('gives a scoped rule its description, but not from a code block', () => {
      const imported = (body: string): string =>
        importContent(`---\nglobs: src/**\n---\n\n${body}`, 'a.mdc').prsContent;

      expect(imported('  # Web rules\n\nText.\n')).toContain('description: "Web rules"');
      expect(imported('# Web rules\r\n\r\nText.\r\n')).toContain('description: "Web rules"');
      expect(imported('- Run:\n\n  ```sh\n  # Install\n  ```\n')).toContain(
        'description: "a rules"'
      );
    });

    it('does not keep a file that only references another one', async () => {
      const { result } = await importSources({
        'CLAUDE.md': '  # Shop\n\n@AGENTS.md\n',
        'AGENTS.md': '## Style\n\n- One\n',
      });

      expect(result.warnings.join('\n')).toContain('"Shop"');
    });
  });

  it.each([
    ['context', '## Never push to main\n\n- Use tabs\n', '## Never push to main'],
    ['knowledge', '## Testing\n\nRun vitest.\n', '## Testing'],
    ['identity', '## Project\n\nYou are a developer of the shop.\n', '## Project'],
    ['a section without text', '# Never push to main\n', '# Never push to main'],
    ['a deeper heading', '### Read these first\n\n1. The playbook\n', '### Read these first'],
  ])('keeps the heading of %s', async (_name, content, heading) => {
    const { output } = await importSources({ 'CLAUDE.md': content });

    expect(lines(output)).toContain(heading);
    expect(lines(importContent(content, 'CLAUDE.md').prsContent)).toContain(heading);
  });

  it.each(['# CLAUDE.md', '# claude.md'])('leaves out %s', async (heading) => {
    const { output } = await importSources({ 'CLAUDE.md': `${heading}\n\nSome notes.\n` });

    expect(output).toContain('Some notes.');
    expect(output.toLowerCase()).not.toContain(heading.toLowerCase());
  });

  it('keeps a file name below the first level', async () => {
    const { output } = await importSources({ 'CLAUDE.md': '## CLAUDE.md\n\nSome notes.\n' });

    expect(lines(output)).toContain('## CLAUDE.md');
  });

  it.each(['Rules', 'Code Style', 'typescript', 'Contribution notes'])(
    'keeps a list under "%s" in context, with its heading',
    async (heading) => {
      const content = `## ${heading}\n\n- Always run the tests\n- Use strict mode\n`;
      const { result, output } = await importSources({ 'CLAUDE.md': content });

      expect(result.files.has('restrictions.prs')).toBe(false);
      expect(result.files.has('standards.prs')).toBe(false);
      expect(output).toContain(
        `    ## ${heading}\n    \n    - Always run the tests\n    - Use strict mode`
      );
    }
  );

  it.each(["Don'ts", 'Restrictions', 'Forbidden'])(
    'writes a list under "%s" as restrictions',
    async (heading) => {
      const { result, output } = await importSources({
        'CLAUDE.md': `## ${heading}\n\n- Commit secrets\n`,
      });

      expect(result.files.has('restrictions.prs')).toBe(true);
      expect(output).not.toContain(`## ${heading}`);
    }
  );

  it('writes text shared by two files once, under each heading it has', async () => {
    const shared = '## Style\n\nUse tabs.\n';
    const { output } = await importSources({
      'CLAUDE.md': `${shared}\nKeep lines short.\n`,
      'AGENTS.md': `${shared}\n## Never do this\n\nUse tabs.\n`,
    });

    expect(output.split('## Style')).toHaveLength(2);
    expect(output.split('Keep lines short.')).toHaveLength(2);
    expect(output).toContain('## Never do this\n    \n    Use tabs.');
  });

  it('repeats a heading for the text that only the second file has', async () => {
    const { output } = await importSources({
      'CLAUDE.md': '## Style\n\nUse tabs.\n',
      'AGENTS.md': '## Style\n\nUse tabs.\n\nNo semicolons.\n',
    });

    expect(output.split('Use tabs.')).toHaveLength(2);
    expect(output).toContain('## Style\n    \n    No semicolons.');
  });

  it('writes a parent heading once when two files are the same', async () => {
    const content = '## Context\n\n### Libraries\n\nChevrotain.\n';
    const { output } = await importSources({ 'CLAUDE.md': content, 'AGENTS.md': content });

    expect(output.split('## Context')).toHaveLength(2);
    expect(output.split('Chevrotain.')).toHaveLength(2);
  });

  it('keeps the parent heading of a subsection that only one file has', async () => {
    const { output } = await importSources({
      'CLAUDE.md': '## Context\n\n### Libraries\n\nChevrotain.\n',
      'AGENTS.md': '## Context\n\n### Hosting\n\nCloudflare.\n',
    });

    expect(output).toContain('## Context\n    \n    ### Hosting\n    \n    Cloudflare.');
  });

  it('keeps the heading of an identity that is not the one kept', async () => {
    const { output } = await importSources({
      'CLAUDE.md': '## Role\n\nYou are a developer of the shop and you answer briefly.\n',
      'AGENTS.md': '## Never log card numbers\n\nYou are a developer.\n',
    });

    expect(lines(output)).toContain('## Never log card numbers');
  });

  it('lists the scoped rules with their files', async () => {
    const { result } = await importSources({
      '.cursor/rules/react.mdc': '---\nglobs: src/**\n---\n\n- Use hooks.\n',
      'CLAUDE.md': 'Notes.\n',
    });

    expect(result.scopedRules).toEqual([
      { name: 'react', file: join(dir, '.cursor/rules/react.mdc') },
    ]);
  });

  it('names a heading whose only text was a reference', async () => {
    const { result } = await importSources({
      'CLAUDE.md': 'Some notes.\n\n## Shared rules\n\n@AGENTS.md\n',
      'AGENTS.md': '## Style\n\nUse tabs.\n',
    });

    expect(result.warnings).toContain(
      `${join(dir, 'CLAUDE.md')}: heading text was not imported: "Shared rules"`
    );
  });

  describe('subsections', () => {
    const block = (result: MultiImportResult, file: string): string =>
      lines(result.files.get(file) ?? '')
        .filter((line) => line !== '' && !line.startsWith('#!'))
        .join('\n');

    it('keeps a restriction section with subsections as text', async () => {
      const { result } = await importSources({
        'CLAUDE.md':
          "## Don'ts\n\n### Git\n\n- Force push to main\n- Rewrite tags\n\n## Style\n\n- Use tabs\n",
      });

      expect(result.files.has('restrictions.prs')).toBe(false);
      expect(block(result, 'context.prs')).toContain("## Don'ts\n### Git\n- Force push to main");
    });

    it('keeps a restriction title with sections below it as one text unit', async () => {
      const { result } = await importSources({
        'CLAUDE.md': "# Don'ts\n\n## Git\n\n- Force push to main\n",
      });

      expect(block(result, 'context.prs')).toContain("# Don'ts\n## Git\n- Force push to main");
    });

    it('keeps a subsection in the block of its section', async () => {
      const { result } = await importSources({
        'CLAUDE.md':
          '## Style\n\n- Use tabs\n\n## Testing\n\nRun vitest.\n\n### On production\n\n- Delete no rows\n',
      });

      expect(block(result, 'commands.prs')).toContain(
        '## Testing\nRun vitest.\n### On production\n- Delete no rows'
      );
      expect(block(result, 'context.prs')).not.toContain('Delete no rows');
    });

    it('does not move a subsection when its parent text is a copy', async () => {
      const { result } = await importSources({
        'CLAUDE.md': '## API\n\nShared intro.\n\n## Style\n\n- Use tabs\n',
        'AGENTS.md': '## API\n\nShared intro.\n\n### Auth\n\n- Rotate keys\n',
      });

      expect(block(result, 'context.prs')).toContain('## API\n### Auth\n- Rotate keys');
    });

    it('keeps the same subsection under two parents', async () => {
      const { result } = await importSources({
        'CLAUDE.md': '## Frontend\n\nReact app.\n\n### Tests\n\n- Use vitest\n',
        'AGENTS.md': '## Backend\n\nGo app.\n\n### Tests\n\n- Use vitest\n',
      });

      expect(block(result, 'context.prs')).toContain(
        '## Backend\nGo app.\n### Tests\n- Use vitest'
      );
      expect(result.deduplicatedCount).toBe(0);
    });

    it('drops a subsection that another file has under the same parents', async () => {
      const source = '## API\n\n### Auth\n\n#### Keys\n\n### Empty\n';
      const { output } = await importSources({ 'CLAUDE.md': source, 'AGENTS.md': source });

      for (const heading of ['## API', '### Auth', '#### Keys', '### Empty']) {
        expect(lines(output).filter((line) => line === heading)).toHaveLength(1);
      }
    });

    it('keeps two subsections with the same name in one file', async () => {
      const { output } = await importSources({
        'CLAUDE.md': '## API\n\n### Notes\n\nFirst.\n\n### Notes\n\nSecond.\n',
      });

      expect(lines(output).filter((line) => line === '### Notes')).toHaveLength(2);
    });

    it('reads a heading in a code fence as text', async () => {
      const { output } = await importSources({
        'CLAUDE.md': '## API\n\n```sh\n### not a heading\n```\n',
      });

      expect(output).toContain('```sh\n    ### not a heading\n    ```');
    });

    it('keeps an identity with subsections', async () => {
      const content = '## Role\n\nYou are a developer.\n\n### Tone\n\nBe short.\n';
      const { output } = await importSources({ 'CLAUDE.md': content });

      expect(output).toContain('@identity');
      expect(lines(output).join('\n')).toContain('### Tone\n\nBe short.');
    });

    it('moves a losing identity with subsections to context as a whole', async () => {
      const { result } = await importSources({
        'CLAUDE.md': '## Role\n\nYou are a developer of the whole large shop.\n',
        'AGENTS.md': '## Bot\n\nYou are a bot.\n\n### Tone\n\nBe short.\n',
      });

      expect(block(result, 'context.prs')).toContain('## Bot\nYou are a bot.\n### Tone\nBe short.');
    });

    function random(seed: number): (bound: number) => number {
      let state = seed;
      return (bound) => {
        state = (state * 48271) % 2147483647;
        return state % bound;
      };
    }

    /** Each line of text with the headings above it. */
    function chains(markdown: string): string[] {
      const found: string[] = [];
      let stack: string[] = [];
      for (const line of lines(markdown)) {
        const level = /^(#{1,6}) /.exec(line)?.[1]?.length;
        if (line.startsWith('# Source: ')) continue;
        if (line.startsWith('@')) stack = [];
        else if (level) {
          stack = [...stack.filter((h) => h.indexOf(' ') < level), line];
          found.push(stack.join(' > '));
        } else if (line.startsWith('- ') || line.endsWith('.')) {
          found.push([...stack, line].join(' > '));
        }
      }
      return found;
    }

    function isRestriction(chain: string, restricted: string): boolean {
      const [root, below, ...deeper] = chain.split(' > ');
      const text = below?.replace(/^- /, '') ?? '';
      return root === "## Don'ts" && deeper.length === 0 && restricted.includes(text);
    }

    function tree(next: (bound: number) => number): string {
      const names = ['API', 'Testing', "Don'ts", 'Style', 'Notes'];
      const parts: string[] = [];
      let level = 2;
      for (let index = 0; index < 8; index++) {
        parts.push(`${'#'.repeat(level)} ${names[next(names.length)]}`);
        if (next(3) > 0) parts.push(`Text ${next(4)}.`);
        if (next(2) > 0) parts.push(`- Item ${next(4)}`);
        level = 2 + next(Math.min(level, 3));
      }
      return `${parts.join('\n\n')}\n`;
    }

    it('keeps every heading and line under the same headings', async () => {
      for (let seed = 1; seed <= 150; seed++) {
        const next = random(seed);
        const sources = { 'CLAUDE.md': tree(next), 'AGENTS.md': tree(next) };

        const { result } = await importSources(sources);

        const text = [...result.files.values()].join('\n@end\n');
        const written = new Set(chains(text));
        const restricted = result.files.get('restrictions.prs') ?? '';
        const missing = Object.values(sources)
          .flatMap(chains)
          .filter((chain) => !written.has(chain))
          // A plain restriction section becomes the list of @restrictions, without its heading
          .filter((chain) => !isRestriction(chain, restricted));
        expect(missing, `seed ${seed}: ${JSON.stringify(sources)}`).toEqual([]);
      }
    }, 60_000);
  });

  describe('lists of two files', () => {
    const fence = '  ```sh\n  pnpm test\n  ```';
    const style = (...items: string[]): string => `## Style\n\n${items.join('\n')}\n`;
    const count = (output: string, line: string): number =>
      lines(output).filter((found) => found === line).length;

    it('keeps the lines that lead to a code block when the lists differ after it', async () => {
      const list = (last: string): string => style('- Use tabs', '- Run:', '', fence, `- ${last}`);
      const { result, output } = await importSources({
        'CLAUDE.md': list('Keep lines short'),
        'AGENTS.md': list('No semicolons'),
      });

      const second = lines(output.slice(output.lastIndexOf('## Style'))).join('\n');
      expect(second).toContain(lines(list('No semicolons')).join('\n').trimEnd());
      expect(count(output, '- Run:')).toBe(2);
      expect(result.deduplicatedCount).toBe(0);
    });

    it.each([
      ['a code block', fence, '  ```sh\n  pnpm lint\n  ```'],
      ['a paragraph', '  In the root.', '  In the package.'],
      ['a nested list', '  - vitest', '  - eslint'],
      ['a tab', '\tIn the root.', '\tIn the package.'],
      ['two paragraphs', '  Then:\n\n  In the root.', '  Then:\n\n  In the package.'],
    ])('keeps an item with %s that differs', async (_name, first, second) => {
      const { output } = await importSources({
        'CLAUDE.md': style('- Run:', '', first),
        'AGENTS.md': style('- Run:', '', second),
      });

      expect(lines(output).join('\n')).toContain(
        lines(`## Style\n\n- Run:\n\n${second}`).join('\n')
      );
    });

    it('writes equal lists once and only the extra item again', async () => {
      const list = ['- Use tabs', '- Run:', '', fence];
      const { output } = await importSources({
        'CLAUDE.md': style(...list),
        'AGENTS.md': style(...list, '', '- No semicolons'),
      });

      expect(count(output, '- Use tabs')).toBe(1);
      expect(count(output, 'pnpm test')).toBe(1);
      expect(output).toContain('## Style\n    \n    - No semicolons');
    });

    it.each([
      ['items', '- Use tabs', '- Keep lines short', '- No semicolons'],
      ['numbered items', '1. Use tabs', '2. Keep lines short', '3. No semicolons'],
      ['indented items', '  - Use tabs', '  - Keep lines short', '  - No semicolons'],
      ['items with one stray space', '- Use tabs', ' - Keep lines short', '- No semicolons'],
    ])('compares %s with blank lines between them one by one', async (_name, ...items) => {
      const [first, second, third] = items;
      const { output } = await importSources({
        'CLAUDE.md': style(first.replace('Use tabs', 'Other'), '', first),
        'AGENTS.md': style(first, '', second, '', third),
      });

      for (const item of items) expect(count(output, item.trim())).toBe(1);
    });

    it('does not put a code block into the list above its paragraph', async () => {
      const { output } = await importSources({
        'CLAUDE.md': '## Style\n\nFor example:\n',
        'AGENTS.md': '## Style\n\n- Use tabs\n\nFor example:\n\n    let a;\n',
      });

      expect(output).toContain('- Use tabs\n    \n    For example:\n    \n        let a;');
    });

    it('keeps the item above the text of an identity that is not kept', async () => {
      const { output } = await importSources({
        'CLAUDE.md': 'You are a developer of the whole large shop.\n\n- Run:\n\n  In the root.\n',
        'AGENTS.md': 'You are a developer.\n\n- Run:\n\n  In the package.\n',
      });

      expect(lines(output).join('\n')).toContain('- Run:\n\nIn the package.');
    });

    it('keeps every line under the same heading and item', async () => {
      let state = 11;
      const next = (bound: number): number => {
        state = (state * 48271) % 2147483647;
        return state % bound;
      };
      const block = (pad: string): string =>
        [
          `${pad}\`\`\`sh\n${pad}run ${next(3)}\n\n${pad}- code ${next(3)}\n${pad}\`\`\``,
          `${pad}More ${next(3)}.`,
          `${pad}- Nested ${next(3)}\n\n${pad}  Deep ${next(3)}.`,
        ][next(3)]!;
      const file = (): string => {
        const parts: string[] = [];
        for (let index = 0; index < 7; index++) {
          if (index === 0 || next(4) === 0) parts.push(`\n## Part ${next(2)}\n`);
          const isText = next(4) === 0;
          parts.push(isText ? `\nText ${next(3)}.\n` : `- Item ${next(3)}`);
          if (next(2) === 0) parts.push(`\n${block(isText ? '    ' : '  ')}`);
          if (next(3) === 0) parts.push('');
        }
        return `${parts.join('\n')}\n`;
      };
      /** Each line below its heading and the items or the text it belongs to. */
      const owners = (markdown: string): string[] => {
        const found = new Set<string>();
        let above: [indent: number, line: string][] = [];
        for (const line of markdown.split('\n')) {
          const text = line.trim();
          const indent = line.length - line.trimStart().length;
          if (text === '') continue;
          if (text.startsWith('## ')) above = [[-1, text]];
          else above = [...above.filter(([outer]) => outer < indent), [indent, text]];
          found.add(above.map(([, owner]) => owner).join(' > '));
        }
        return [...found].sort((a, b) => a.localeCompare(b));
      };

      for (let trial = 0; trial < 150; trial++) {
        const texts = [file(), file()];
        const { result } = await importSources({ 'CLAUDE.md': texts[0]!, 'AGENTS.md': texts[1]! });

        const body = (result.files.get('context.prs') ?? '').split('"""')[1] ?? '';
        const written = body.replaceAll('\n    ', '\n');
        expect(owners(written), texts.join('=====\n')).toEqual(owners(texts.join('\n')));
      }
    }, 60_000);
  });

  describe('references', () => {
    const agents = '# Acme\n\n## Rules\n\n- Use strict mode\n';
    const frontmatter = '---\nalwaysApply: true\n---\n';

    it.each([
      ['a reference', `${frontmatter}\n@../../AGENTS.md\n`],
      ['a heading and a reference', `${frontmatter}# Base\n\n@../../AGENTS.md\n`],
    ])('reads a Cursor rule with only %s as a pointer', async (_name, content) => {
      const { result } = await importSources({
        '.cursor/rules/base.mdc': content,
        'AGENTS.md': agents,
      });

      expect(result.perFileReports[0]!.pointsTo).toEqual([join(dir, 'AGENTS.md')]);
      expect(result.perFileReports[1]!.sectionCount).toBeGreaterThan(0);
    });

    it('marks a Cursor rule that always applies and has no text as empty', async () => {
      const { result } = await importSources({
        '.cursor/rules/base.mdc': frontmatter,
        'AGENTS.md': agents,
      });

      expect(result.perFileReports[0]).toMatchObject({ sectionCount: 0, empty: true });
    });

    it('keeps the headings that did not hold the reference', async () => {
      const { result, output } = await importSources({
        'CLAUDE.md':
          '@AGENTS.md\n\n## Backend\n\n### Errors\n\n- Return codes\n\n## Never do this\n\n## Last\n\n### Errors\n\n- Swallow exceptions\n',
        'AGENTS.md': agents,
      });

      for (const heading of ['## Backend', '## Never do this', '## Last']) {
        expect(lines(output)).toContain(heading);
      }
      expect(result.warnings.join()).not.toContain('heading text was not imported');
    });
  });

  describe('order of text from several files', () => {
    const context = (result: MultiImportResult): string =>
      lines(result.files.get('context.prs') ?? '')
        .filter((line) => line !== '')
        .join('\n');

    const intro = 'Run the whole suite before each commit.';
    const sources = [
      'This file guides the work in this repo.\n\n## Never do this\n\n- Push to main\n',
      `${intro}\n\n## Style\n\n- Use tabs\n`,
      'You are an expert developer of a large payment system in TypeScript.\n\n## API\n\n- Use REST\n',
    ];

    it.each([
      [
        'instruction files',
        [`# CLAUDE.md\n\n${sources[0]}`, `# AGENTS.md\n\n${sources[1]}`, sources[2]!],
        ['CLAUDE.md', 'AGENTS.md', '.github/copilot-instructions.md'],
      ],
      [
        'Cursor rules',
        sources.map((source) => `---\nalwaysApply: true\n---\n\n${source}`),
        ['.cursor/rules/a.mdc', '.cursor/rules/b.mdc', '.cursor/rules/c.mdc'],
      ],
    ])('puts text without a heading above every heading of %s', async (_name, texts, names) => {
      const { result } = await importSources(
        Object.fromEntries(names.map((name, index) => [name, texts[index]!]))
      );

      const output = context(result);
      expect(output.indexOf(intro)).toBeGreaterThan(-1);
      expect(output.indexOf(intro)).toBeLessThan(output.indexOf('## Never do this'));
    });

    it('raises a deeper section that another file would take in', async () => {
      const { result } = await importSources({
        'CLAUDE.md': '## Never do this\n\n- Push to main\n',
        'AGENTS.md': '### Style\n\n- Use tabs\n\n#### Indent\n\nTwo spaces.\n\n### More\n',
      });

      expect(context(result)).toContain('## Style\n- Use tabs\n### Indent\nTwo spaces.\n## More');
    });

    it('raises a losing identity that is deeper than the text before it', async () => {
      const { result } = await importSources({
        'CLAUDE.md':
          '### Role\n\nYou are a developer of the whole large shop.\n\n### Bot\n\nYou are a bot.\n\n## Style\n\n- Use tabs\n',
      });

      expect(context(result)).toContain('- Use tabs\n## Bot\nYou are a bot.');
    });

    it('raises a section after a first level heading that is not a title', async () => {
      const { result } = await importSources({
        'CLAUDE.md': '## API\n\nYou are a bot.\n\n# Notes\n\nShort.\n\n# Rules\n\nUse tabs.\n',
        'AGENTS.md': '# Role\n\nYou are a developer of the whole large shop.\n',
      });

      expect(context(result)).toContain('Use tabs.\n# API');
    });

    it('raises a section out of the title of another file', async () => {
      const rule = '---\nalwaysApply: true\n---\n\n';
      const { result } = await importSources({
        '.cursor/rules/never.mdc': `${rule}# Never do this\n\n## Git\n\n- Force push\n`,
        '.cursor/rules/style.mdc': `${rule}## Style\n\n- Use tabs\n`,
      });

      expect(context(result)).toContain('- Force push\n# Style\n- Use tabs');
    });

    it('keeps a section under a title that two files share', async () => {
      const file = '# Never do this\n\n## Git\n\n- Force push\n';
      const { result } = await importSources({
        'CLAUDE.md': file,
        'AGENTS.md': `${file}\n## Database\n\n- Drop tables\n`,
      });

      expect(context(result)).toContain(
        '# Never do this\n## Git\n- Force push\n## Database\n- Drop tables'
      );
    });

    it('keeps the heading of a section that follows a deeper one under a title', async () => {
      const { result } = await importSources({
        'CLAUDE.md': '# CLAUDE.md\n\nGuide one.\n\n# Rules\n\nRule text.\n',
        'AGENTS.md':
          '# AGENTS.md\n\nGuide two.\n\n### Deep\n\nDeep text.\n\n## Upper\n\nUpper text.\n\n# Other\n\nOther text.\n',
      });

      expect(context(result)).toMatch(/\n#+ Upper\nUpper text\./);
    });

    it('keeps the level of a section under the title of its own file', async () => {
      const { result } = await importSources({
        'CLAUDE.md': '# Shop\n\n## Style\n\n- Use tabs\n',
      });

      expect(context(result)).toContain('# Shop\n## Style');
    });

    it('never moves a line under a heading of another section', async () => {
      const names = ['Style', 'Git', 'Notes', 'API'];
      let state = 7;
      const next = (bound: number): number => {
        state = (state * 48271) % 2147483647;
        return state % bound;
      };
      let id = 0;
      const file = (): string => {
        const parts = next(3) === 0 ? [`Text${id++}.`] : [];
        const base = 1 + next(3);
        for (let index = next(4); index >= 0; index--) {
          parts.push(`${'#'.repeat(base + next(3))} ${names[next(names.length)]}`);
          parts.push(`Text${id++}.`);
        }
        return `${parts.join('\n\n')}\n`;
      };
      /** The names of the headings above each text, without their levels. */
      const chains = (markdown: string): Map<string, string[]> => {
        const found = new Map<string, string[]>();
        let stack: [number, string][] = [];
        for (const line of lines(markdown)) {
          const heading = /^(#{1,6}) (.*)$/.exec(line);
          if (heading) {
            const level = heading[1]!.length;
            stack = [...stack.filter(([above]) => above < level), [level, heading[2]!]];
          } else if (line.startsWith('@')) {
            stack = [];
          } else if (line.startsWith('Text')) {
            found.set(
              line,
              stack.map(([, name]) => name)
            );
          }
        }
        return found;
      };

      for (let trial = 0; trial < 150; trial++) {
        const texts = Array.from({ length: 1 + next(3) }, file);
        const { result } = await importSources(
          Object.fromEntries(
            ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']
              .slice(0, texts.length)
              .map((name, index) => [name, texts[index]!])
          )
        );
        const written = chains([...result.files.values()].join('\n'));

        const titleOf = (source: string): string | undefined =>
          lines(source).filter((line) => line.startsWith('# ')).length === 1
            ? /^# (.*)$/m.exec(source)?.[1]
            : undefined;
        for (const source of texts) {
          const title = titleOf(source);
          for (const [text, chain] of chains(source)) {
            const want = chain.filter((name, depth) => !(depth === 0 && name === title));
            const got = written.get(text) ?? ['missing'];
            // The title of the own file may stay above the line
            const under = got.length > want.length && got[0] === title ? got.slice(1) : got;
            expect(under, texts.join('=====\n')).toEqual(want);
          }
        }
      }
    }, 60_000);
  });
});
