import { afterAll, describe, expect, it } from 'vitest';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { compilePrompt, removeTempProjects } from './temp-project.js';

const TARGETS = Object.keys(BUILTIN_FORMATTERS);
/** The prompt targets write an array as nested items. */
const isPrompt = (name: string): boolean => name === 'bundle' || name === 'prompt-text';

/** A list which is deeper than the last line of its text. */
const list = (name: string): string =>
  `"""\n    - ${name} a\n      - ${name} b\n    - ${name} c\n  End.\n"""`;

/** The list on lines of its own, with its levels. */
const written = (name: string): RegExp =>
  new RegExp(`[:,;](?:\\*\\*)?\\n( *)- ${name} a\\n\\1 {2}- ${name} b\\n\\1- ${name} c\\n *End\\.`);

const compile = (blocks: string, name: string): Promise<string> =>
  compilePrompt(blocks, 'identity, context, standards', name);

afterAll(removeTempProjects);

describe('a block as the value of a known field', () => {
  it.each(TARGETS)('starts below its label in @standards for %s', async (name) => {
    const output = await compile(
      `@context { project: "P" }\n@standards {\n  git: { scope: ${list('Scope')} types: ["feat", ${list('Type')}] }\n` +
        `  config: { eslint: ${list('Lint')} viteRoot: ${list('Vite')} }\n` +
        `  diagrams: { types: ["flow", ${list('Diagram')}] }\n}`,
      name
    );

    expect(output).toMatch(written('Scope'));
    expect(output).toMatch(written('Lint'));
    expect(output).toMatch(written('Vite'));
    if (isPrompt(name)) return;
    expect(output).toMatch(written('Diagram'));
    // GitHub and Antigravity write the types as inline code
    if (name !== 'github' && name !== 'antigravity') expect(output).toMatch(written('Type'));
  });

  it.each(TARGETS)('starts below its label as a heading for %s', async (name) => {
    const output = await compile(
      `@context { runtime: "Node" }\n@standards { git: { scope: """\n# Scope\nOne.\n""" } config: { eslint: """\n# Lint\nTwo.\n""" } }`,
      name
    );

    expect(output).toMatch(/scope:\n *# Scope\n *One\./i);
    expect(output).toMatch(/eslint:\n *# Lint\n *Two\./i);
  });

  // GitHub and Antigravity write the format as the text of a link
  it.each(TARGETS.filter((name) => name !== 'github' && name !== 'antigravity'))(
    'starts below the label of the commit format for %s',
    async (name) => {
      const output = await compile(
        `@context { project: "P" }\n@standards { git: { format: ${list('Format')} } }`,
        name
      );

      expect(output).toMatch(written('Format'));
    }
  );

  it.each(TARGETS.filter((name) => !isPrompt(name)))(
    'starts on its own line in the tech stack for %s',
    async (name) => {
      const output = await compile(
        `@context { languages: ["TypeScript", ${list('Lang')}] runtime: ${list('Run')} }\n@standards { a: "b" }`,
        name
      );

      expect(output).toMatch(written('Lang'));
      expect(output).toMatch(/- Run a\n *- Run b\n *- Run c/);
      expect(output).not.toMatch(/[:,.](?:\*\*)? +- Run a/);
    }
  );

  it('does not take in the next label for antigravity', async () => {
    const output = await compile(
      `@context { techStack: ${list('Stack')} frameworks: ${list('Frame')} runtime: "Node" monorepo: { tool: ${list('Tool')} } }\n@standards { a: "b" }`,
      'antigravity'
    );

    expect(output).toMatch(written('Stack'));
    expect(output).toMatch(written('Frame'));
    expect(output).toMatch(written('Tool'));
    expect(output).toMatch(/End\.\n\n\*\*Runtime:\*\* Node\n\*\*Monorepo:\*\*\n/);
  });

  it('starts below the name of a command for antigravity', async () => {
    const output = await compile(
      `@context { a: "b" }\n@standards { a: "b" }\n@shortcuts { "/go": ${list('Go')} }`,
      'antigravity'
    );

    expect(output).toMatch(written('Go'));
  });

  it('starts below its label in a rule of the code style for claude', async () => {
    const output = await compile(
      `@context { a: "b" }\n@standards { typescript: { strictMode: true exports: true } naming: { files: ${list('File')} } }\n@guards { globs: ["**/*.ts"] }`,
      'claude'
    );

    expect(output).toContain(
      '- Strict TypeScript, no `any` types\n- Named exports only\n- Files:\n'
    );
    expect(output).toMatch(written('File'));
  });

  it('starts below its label in the configuration files of the context for cursor', async () => {
    const output = await compile(
      `@context { "configuration-files": { a: [${list('Conf')}, "x"] b: { c: ${list('Key')} } } }\n@standards { a: "b" }`,
      'cursor'
    );

    expect(output).toMatch(written('Conf'));
    expect(output).toMatch(written('Key'));
  });
});

describe('a value which needs lines of its own', () => {
  it.each(TARGETS)('writes a link reference below its label for %s', async (name) => {
    const output = await compile(
      '@context { notes: """\n[docs]: https://docs.example\nSee [docs].\n""" }\n@standards { a: "b" }',
      name
    );

    expect(output).toMatch(/\n *\n *\[docs\]: https:\/\/docs\.example\n *See \[docs\]\./);
  });

  it.each(TARGETS.filter((name) => name !== 'cursor' && !isPrompt(name)))(
    'writes a commit example with a body as code for %s',
    async (name) => {
      const output = await compile(
        '@context { a: "b" }\n@standards { git: { example: """\nfeat: a\n\nThe body.\n""" } }',
        name
      );

      expect(output).toMatch(/- Example:\n( +)```\n\1feat: a\n\n\1The body\.\n\1```$/m);
    }
  );

  it.each(['github', 'antigravity'])('starts below the link of the format for %s', async (name) => {
    const output = await compile(
      `@context { a: "b" }\n@standards { git: { format: ${list('Format')} types: ["feat", ${list('Type')}] } }`,
      name
    );

    expect(output).toMatch(/- Use \[this format\]\([^)]+\):\n/);
    expect(output).toMatch(written('Format'));
    expect(output).toContain('- Types: `feat`,\n');
    expect(output).toMatch(written('Type'));
  });

  it('keeps an example which is a fence for claude', async () => {
    const output = await compile(
      '@context { a: "b" }\n@standards { git: { example: """\n```text\nfeat: a\n```\n""" } }',
      'claude'
    );

    expect(output).toContain('- Example:\n  ```text\n  feat: a\n  ```\n');
  });

  it('keeps a fence in the tech stack for cursor', async () => {
    const output = await compile(
      '@context { techStack: """\n- Vue\n```sh\nnode -v\n```\n""" runtime: "Node" }\n@standards { a: "b" }',
      'cursor'
    );

    expect(output).toMatch(/Tech stack: Vue\n```sh\nnode -v\n```\n+Node\n/);
  });
});

describe('a value of one line of a known field', () => {
  it.each(TARGETS)('stays behind its label for %s', async (name) => {
    const output = await compile(
      `@context { languages: ["TypeScript", "Go"] }\n@standards { git: { scope: "- name" } config: { eslint: "base" viteRoot: "dir" } diagrams: { types: ["flow", "state"] } }`,
      name
    );

    expect(output).toMatch(/scope: - name$/im);
    expect(output).toMatch(/eslint: base/i);
    expect(output).toMatch(/vite ?root: dir/i);
    if (isPrompt(name)) return;
    expect(output).toContain('TypeScript, Go');
    expect(output).toContain('flow, state');
  });
});
