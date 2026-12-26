import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';
import type { TargetConfig } from '@promptscript/core';

const PROJECT = `@meta { id: "hidden" syntax: "1.6.0" }
@skills { deploy: { description: "Deploy." content: "Do it." userInvocable: false } }
`;

async function compile(
  targets: { name: string; config?: TargetConfig }[]
): Promise<{ shared: string | undefined; warnings: string[] }> {
  const root = createTempProject({ 'project.prs': PROJECT });
  const compiler = createProjectCompiler(root, targets);
  const result = await compiler.compile(join(root, 'project.prs'));
  return {
    shared: result.outputs.get('.claude/skills/deploy/SKILL.md')?.content,
    warnings: result.warnings
      .filter(({ message }) => message.includes('nothing can use'))
      .map(({ message }) => message),
  };
}

afterEach(removeTempProjects);

describe('userInvocable: false with the grok target', () => {
  it('should warn for grok without a version, which writes the full output', async () => {
    const { shared, warnings } = await compile([{ name: 'grok' }]);

    expect(shared).toContain('user-invocable: false');
    expect(warnings).toHaveLength(1);
  });

  it('should not warn for grok with version simple, which writes no skill files', async () => {
    const { shared, warnings } = await compile([{ name: 'grok', config: { version: 'simple' } }]);

    expect(shared).toBeUndefined();
    expect(warnings).toEqual([]);
  });

  it('should warn for grok with version full', async () => {
    const { shared, warnings } = await compile([{ name: 'grok', config: { version: 'full' } }]);

    expect(shared).toContain('user-invocable: false');
    expect(warnings).toHaveLength(1);
  });

  it('should write the key to the shared file of claude next to grok without a version', async () => {
    const { shared, warnings } = await compile([{ name: 'claude' }, { name: 'grok' }]);

    expect(shared).toContain('user-invocable: false');
    expect(warnings).toHaveLength(1);
  });
});
