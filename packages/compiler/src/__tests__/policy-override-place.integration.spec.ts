import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "p" syntax: "1.6.0" }\n';

afterEach(removeTempProjects);

/** The places of the findings of a policy which denies `bye`. */
async function findings(files: Record<string, string>): Promise<string[]> {
  const root = createTempProject(
    Object.fromEntries(Object.entries(files).map(([name, text]) => [name, META + text]))
  );
  const compiler = createProjectCompiler(root, [], {
    validator: {
      policies: [{ name: 'words', kind: 'content-rules', severity: 'error', deny: ['bye'] }],
    },
  });
  const { errors } = await compiler.compile(join(root, 'project.prs'));
  return errors.map(({ location }) => {
    const { file = '', line, column } = location ?? {};
    return `${file.replace(`${root}/`, '')}:${line}:${column}`;
  });
}

describe('a policy finding after an @override', () => {
  const base = '@prompts { p: { description: "d" user: "hello" } }\n';

  it('stays at the prompt, not at its first field', async () => {
    const places = await findings({
      'base.prs': base,
      'project.prs':
        '@inherit ./base\n@override prompts.p {\n  description: "d"\n  user: "bye"\n}\n',
    });

    expect(places).toEqual(['base.prs:2:12']);
  });

  it('is at the same prompt when only the field is overridden', async () => {
    const places = await findings({
      'base.prs': base,
      'project.prs': '@inherit ./base\n@override prompts.p.user { "bye" }\n',
    });

    expect(places).toEqual(['base.prs:2:12']);
  });
});
