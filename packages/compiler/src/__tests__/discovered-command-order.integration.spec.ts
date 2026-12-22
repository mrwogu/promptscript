import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

afterEach(removeTempProjects);

describe('order of discovered commands', () => {
  it.each([
    ['leading blank lines', '\n\n\nalpha body\n', '\ngamma body\n'],
    ['a byte order mark', '\uFEFFalpha body\n', 'gamma body\n'],
  ])('should follow the file names with %s', async (_name, alpha, gamma) => {
    const root = createTempProject({
      'project.prs': '@meta { id: "order" syntax: "1.4.0" }\n@identity { """Probe.""" }\n',
      '.promptscript/commands/alpha.md': alpha,
      '.promptscript/commands/beta.md': 'beta body\n',
      '.promptscript/commands/gamma.md': gamma,
    });
    const compiler = createProjectCompiler(root, ['claude']);

    const result = await compiler.compile(join(root, 'project.prs'));

    const emitted = [...result.outputs.values()].map((output) => output.content).join('\n');
    expect([...new Set(emitted.match(/(alpha|beta|gamma) body/g))]).toEqual([
      'alpha body',
      'beta body',
      'gamma body',
    ]);
  });
});
