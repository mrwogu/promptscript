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

async function compile(name: string): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), 'prs-text-indent-'));
  directories.push(directory);
  const registryPath = join(directory, 'registry');
  mkdirSync(registryPath);
  const entry = join(directory, 'project.prs');
  writeFileSync(entry, SOURCE);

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
