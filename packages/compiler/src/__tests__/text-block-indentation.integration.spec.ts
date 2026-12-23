import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Compiler } from '../compiler.js';

/**
 * The parser removes the common indentation of a text block. What is left has
 * a meaning, so it must reach the output of every target.
 */

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const SOURCE = `@meta {
  id: "text-block-indentation"
  syntax: "1.4.0"
}

@identity {
  """
  Identity:
      identity code
        deeper
  """
}

@context {
  architecture: """
    - ARCH_PARENT
      - ARCH_CHILD
  """
}

@standards {
  """
  Rule:
      if ready:
          run()
  """
  layout: """
    - LAYOUT_PARENT
      - LAYOUT_CHILD
  """
}

@examples {
  python: {
    input: """
      def f():
          return 1
    """
    output: """
      def g():
          return 2
    """
  }
}
`;

/** Text that starts on the line of the opening quotes. */
const INLINE_SOURCE = `@meta {
  id: "text-block-inline-start"
  syntax: "1.4.0"
}

@identity {
  """## Localized Project
    Project details
      - nested
  """
}

@standards {
  """Rule one.
    Rule two.
  """
}

@examples {
  git: {
    input: """git add .
    git commit"""
    output: "done"
  }
}

@skills {
  demo: {
    description: "Demo"
    content: "Body"
    examples: {
      nested: {
        input: """skill add .
          skill commit"""
        output: "done"
      }
    }
  }
}
`;

async function compile(name: string, source = SOURCE): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), 'prs-text-indent-'));
  directories.push(directory);
  const registryPath = join(directory, 'registry');
  mkdirSync(registryPath);
  const entry = join(directory, 'project.prs');
  writeFileSync(entry, source);

  const compiler = new Compiler({
    resolver: { registryPath, projectRoot: directory, cache: false },
    formatters: [{ name }],
  });
  const result = await compiler.compile(entry);

  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map((output) => output.content).join('\n');
}

describe('indentation inside a text block', () => {
  it.each(['claude', 'cursor', 'github', 'factory', 'codex', 'gemini', 'antigravity'])(
    '%s keeps it in standards and examples',
    async (name) => {
      const output = await compile(name);

      expect(output).toContain('Rule:\n    if ready:\n        run()');
      expect(output).toMatch(/^( *)- - LAYOUT_PARENT\n\1 {4}- LAYOUT_CHILD$/m);
      expect(output).toContain('def f():\n    return 1');
      expect(output).toContain('def g():\n    return 2');
    }
  );

  // Antigravity prints the architecture without any indentation.
  it.each(['claude', 'cursor', 'github', 'factory', 'codex', 'gemini'])(
    '%s keeps it in the architecture property',
    async (name) => {
      expect(await compile(name)).toMatch(/^( *)- ARCH_PARENT\n\1 {2}- ARCH_CHILD$/m);
    }
  );

  it('cursor keeps it in the identity', async () => {
    expect(await compile('cursor')).toContain('Identity:\n    identity code\n      deeper');
  });
});

describe('text on the line of the opening quotes', () => {
  it.each(['claude', 'cursor', 'github', 'factory', 'codex', 'gemini', 'antigravity'])(
    '%s prints no source indentation of the lines below',
    async (name) => {
      const output = await compile(name, INLINE_SOURCE);

      expect(output).toContain('\nProject details\n');
      expect(output).toContain('Rule one.\nRule two.');
      expect(output).toContain('git add .\ngit commit\n');
    }
  );

  it('gemini prints none in the examples of a skill', async () => {
    expect(await compile('gemini', INLINE_SOURCE)).toContain('skill add .\nskill commit\n');
  });
});
