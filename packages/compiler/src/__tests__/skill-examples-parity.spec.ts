import { join } from 'node:path';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const VERSIONS = [undefined, 'simple', 'multifile', 'full'];

function example(name: string, output: string): string {
  return `${name}: { input: "${name} input" output: "${output}" }`;
}

const PROJECT = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@skills {
  inline: {
    description: "Inline"
    content: """Use Conventional Commits."""
    examples: {
      feature: {
        description: "A new feature"
        input: "Added dark mode"
        output: "feat: add dark mode"
      }
    }
  }
  bare: { description: "No content" examples: { ${example('only', 'bare output')} } }
  blank: {
    description: "Blank examples"
    content: """Body."""
    examples: { empty: { input: "  " output: "  " } halfway: { input: "x" output: "" } }
  }
  native: { examples: { ${example('declared', 'native output')} } }
  authored: { examples: { ${example('kept', 'from prs')} ${example('added', 'added output')} } }
  extended: { description: "Extended" content: """Body.""" }
}
@extend skills.extended {
  examples: { ${example('later', 'extended output')} }
}
`;

const NATIVE = `---
name: native
description: From SKILL.md
---

Native body.
`;

const AUTHORED = `---
name: authored
description: Written by hand
---

Authored body.

## Examples

### Example: kept

By the author.

## Rules

Stay short.
`;

interface SkillOutput {
  target: string;
  files: Map<string, string>;
}

/** The skill files of every target which writes any, keyed by skill name. */
async function compileSkills(): Promise<SkillOutput[]> {
  const root = createTempProject({
    '.promptscript/project.prs': PROJECT,
    '.promptscript/skills/native/SKILL.md': NATIVE,
    '.promptscript/skills/authored/SKILL.md': AUTHORED,
  });
  const results: SkillOutput[] = [];
  for (const target of Object.keys(BUILTIN_FORMATTERS)) {
    for (const version of VERSIONS) {
      const compiler = createProjectCompiler(root, [
        version ? { name: target, config: { version } } : { name: target },
      ]);
      const result = await compiler.compile(join(root, '.promptscript/project.prs'));
      expect(result.errors).toEqual([]);
      const files = new Map<string, string>();
      for (const output of result.outputs.values()) {
        const name = /skills\/([^/]+)\/(?:SKILL|skill)\.md$/.exec(output.path)?.[1];
        if (name) files.set(name, output.content);
      }
      if (files.size > 0) results.push({ target: `${target} ${version ?? 'default'}`, files });
    }
  }
  return results;
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe('examples of a skill on every target with skill files', () => {
  let outputs: SkillOutput[] = [];

  beforeAll(async () => {
    outputs = await compileSkills();
  }, 60_000);

  afterAll(removeTempProjects);

  /** The targets where the skill file of `name` fails the check. */
  function failing(name: string, check: (content: string) => boolean): string[] {
    return outputs
      .filter((output) => !check(output.files.get(name) ?? ''))
      .map((output) => output.target);
  }

  it('covers the targets with their own skill rendering', () => {
    const targets = new Set(outputs.map((output) => output.target.split(' ')[0]));

    expect([...targets]).toEqual(
      expect.arrayContaining(['claude', 'github', 'factory', 'grok', 'cursor', 'codex', 'gemini'])
    );
  });

  it('prints an example the same way everywhere', () => {
    const section = [
      'Use Conventional Commits.',
      '',
      '## Examples',
      '',
      '### Example: feature',
      '',
      'A new feature',
      '',
      '**Input:**',
      '',
      '```',
      'Added dark mode',
      '```',
      '',
      '**Output:**',
      '',
      '```',
      'feat: add dark mode',
      '```',
      '',
    ].join('\n');

    expect(failing('inline', (content) => content.endsWith(section))).toEqual([]);
  });

  it('prints the examples of a skill without content', () => {
    expect(
      failing('bare', (content) => content.includes('---\n\n## Examples\n\n### Example: only'))
    ).toEqual([]);
  });

  it('skips blank examples', () => {
    expect(failing('blank', (content) => !content.includes('Example'))).toEqual([]);
  });

  it('adds the examples to a skill from SKILL.md', () => {
    expect(
      failing(
        'native',
        (content) => content.includes('Native body.') && content.includes('native output')
      )
    ).toEqual([]);
  });

  it('prints the examples which @extend adds', () => {
    expect(failing('extended', (content) => content.includes('extended output'))).toEqual([]);
  });

  it('completes the examples section of the author and repeats nothing', () => {
    expect(
      failing(
        'authored',
        (content) =>
          count(content, '## Examples') === 1 &&
          count(content, '### Example: kept') === 1 &&
          !content.includes('from prs') &&
          content.indexOf('added output') > content.indexOf('By the author.') &&
          content.indexOf('added output') < content.indexOf('## Rules')
      )
    ).toEqual([]);
  });
});
