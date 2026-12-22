import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Compiler } from '../compiler.js';

const directories: string[] = [];

function createProject(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-command-order-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('order of discovered commands', () => {
  it.each([
    ['leading blank lines', '\n\n\nalpha body\n', '\ngamma body\n'],
    ['a byte order mark', '\uFEFFalpha body\n', 'gamma body\n'],
  ])('should follow the file names with %s', async (_name, alpha, gamma) => {
    const root = createProject({
      'project.prs': '@meta { id: "order" syntax: "1.4.0" }\n@identity { """Probe.""" }\n',
      '.promptscript/commands/alpha.md': alpha,
      '.promptscript/commands/beta.md': 'beta body\n',
      '.promptscript/commands/gamma.md': gamma,
    });
    const compiler = new Compiler({
      resolver: { registryPath: root, projectRoot: root, localPath: join(root, '.promptscript') },
      formatters: ['claude'],
    });

    const result = await compiler.compile(join(root, 'project.prs'));

    const emitted = [...result.outputs.values()].map((output) => output.content).join('\n');
    expect([...new Set(emitted.match(/(alpha|beta|gamma) body/g))]).toEqual([
      'alpha body',
      'beta body',
      'gamma body',
    ]);
  });
});
