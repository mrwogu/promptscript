import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Compiler } from '../compiler.js';

/**
 * The indentation below the first line of a body has a meaning, for example
 * in code. Only the source indentation of the whole body may go.
 */

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const TARGETS = ['claude', 'cursor', 'github', 'factory', 'codex', 'gemini', 'antigravity'];

const body = (name: string): string => `"""
      ${name}:
          code()
              deeper()
    """`;

const SOURCE = `@meta {
  id: "body-indentation"
  syntax: "1.4.0"
}

@identity { """You are a dev.""" }

@skills {
  demo: {
    description: "Demo"
    content: ${body('SKILL')}
  }
}

@agents {
  helper: {
    description: "Helps"
    content: ${body('AGENT')}
  }
}

@shortcuts {
  "/deploy": {
    description: "Deploy"
    prompt: true
    content: ${body('COMMAND')}
  }
}

@guards {
  api: {
    applyTo: ["src/**/*.ts"]
    description: "API rules"
    content: ${body('GUARD')}
  }
}
`;

async function compile(
  name: string,
  source: string,
  files: Record<string, string> = {}
): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), 'prs-body-indent-'));
  directories.push(directory);
  const registryPath = join(directory, 'registry');
  mkdirSync(registryPath);
  const entry = join(directory, 'project.prs');
  writeFileSync(entry, source);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }

  const compiler = new Compiler({
    resolver: { registryPath, projectRoot: directory, cache: false },
    formatters: [{ name, config: { version: 'full' } }],
  });
  const result = await compiler.compile(entry);

  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map((output) => output.content).join('\n');
}

describe('indentation below the first line of a body', () => {
  it.each(TARGETS)('%s keeps it in every body it prints', async (name) => {
    const output = await compile(name, SOURCE);

    const printed = ['SKILL', 'AGENT', 'COMMAND', 'GUARD'].filter((label) =>
      output.includes(`${label}:\n`)
    );
    expect(printed).not.toEqual([]);
    for (const label of printed) {
      expect(output).toMatch(
        name === 'antigravity'
          ? // Antigravity prints rules and workflows without any indentation.
            new RegExp(`^${label}:\\ncode\\(\\)\\ndeeper\\(\\)`, 'm')
          : new RegExp(`^${label}:\\n {4}code\\(\\)\\n {8}deeper\\(\\)`, 'm')
      );
    }
  });
});

describe('a body from a file', () => {
  const PROJECT = `@meta {
  id: "body-files"
  syntax: "1.4.0"
}

@identity { """You are a dev.""" }

@skills {
  indented: {}
  nested: {}
}
`;
  const FILES = {
    'registry/@skills/indented/SKILL.md':
      '---\nname: indented\ndescription: Indented\n---\n\n    INDENTED:\n        code()\n',
    'registry/@skills/nested/SKILL.md':
      '---\nname: nested\ndescription: Nested\n---\n\nNESTED:\n    code()\n',
  };

  it.each(['claude', 'cursor', 'github', 'factory', 'codex', 'gemini'])(
    '%s loses only the indentation of the whole file',
    async (name) => {
      const output = await compile(name, PROJECT, FILES);

      expect(output).toMatch(/^INDENTED:\n {4}code\(\)$/m);
      expect(output).toMatch(/^NESTED:\n {4}code\(\)$/m);
    }
  );
});
