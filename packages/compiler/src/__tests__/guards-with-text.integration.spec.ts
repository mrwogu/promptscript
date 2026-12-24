import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Compiler } from '../index.js';

const META = '@meta { id: "guards" syntax: "1.6.0" }\n@identity { """x""" }';
const TEXT = '  """\n  Text\n  """\n';

describe('guards in a block which has a text', () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  async function compile(
    guards: string
  ): Promise<{ output: string; rules: string[]; errors: string[] }> {
    const root = mkdtempSync(join(tmpdir(), 'guards-'));
    directories.push(root);
    writeFileSync(join(root, 'project.prs'), `${META}\n@guards {\n${guards}\n}\n`);
    const compiler = new Compiler({
      resolver: { registryPath: root, localPath: root },
      formatters: ['claude', 'github'],
    });

    const result = await compiler.compile(join(root, 'project.prs'));

    return {
      output: [...result.outputs.values()].map((file) => file.content).join('\n'),
      rules: result.warnings.map((warning) => warning.ruleId),
      errors: result.errors.map((error) => error.message),
    };
  }

  const guard = (name: string, requires: string): string =>
    `  ${name}: { applyTo: ["**/*.ts"] requires: ["${requires}"] content: """body of ${name}""" }`;

  it('get the guards which they require', async () => {
    const guards = `${guard('a', 'b')}\n  b: { applyTo: ["**/*.js"] content: """body of b""" }`;
    const expected = await compile(guards);

    const { output } = await compile(`${TEXT}${guards}`);

    expect(output.split('body of b')).toHaveLength(expected.output.split('body of b').length);
  });

  it('are checked for a guard which does not exist', async () => {
    const { rules } = await compile(`${TEXT}${guard('a', 'zz')}`);

    expect(rules).toContain('PS024');
  });

  it('are refused when they require each other', async () => {
    const guards = `${guard('a', 'b')}\n${guard('b', 'a')}`;

    const { errors } = await compile(`${TEXT}${guards}`);

    expect(errors).toEqual((await compile(guards)).errors);
    expect(errors.join()).toContain('Circular');
  });
});
