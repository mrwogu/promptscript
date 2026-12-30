import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const TARGETS = ['claude', 'grok', 'github', 'cursor', 'opencode', 'factory'];

const FIELDS = `
    description: "From prs"
    allowedTools: ["Read", "Bash"]
    userInvocable: false
    disableModelInvocation: true
    argumentHint: "[file]"
    context: "fork"
    agent: "team.reviewer"
    model: "sonnet"
    license: "MIT"
    compatibility: "Needs git"
    metadata: { owner: "core" }
`;
const OTHER_VALUES = [
  'description: From the file',
  'allowed-tools: [Write]',
  'user-invocable: true',
  'disable-model-invocation: false',
  "argument-hint: '[path]'",
  'context: inherit',
  'agent: Explore',
  'model: haiku',
  'license: Apache-2.0',
  'compatibility: Needs jq',
  'metadata: { owner: web }',
].join('\n');

const FACTORY = {
  name: 'x',
  description: 'From prs',
  'allowed-tools': ['Read', 'Bash'],
  'user-invocable': false,
  'disable-model-invocation': true,
};
const ALL = {
  ...FACTORY,
  'argument-hint': '[file]',
  context: 'fork',
  agent: 'team.reviewer',
  license: 'MIT',
  compatibility: 'Needs git',
  metadata: { owner: 'core' },
};

/** The fields which each target writes. Only some map a model. */
const expected = (target: string, hasModel: boolean): Record<string, unknown> => {
  if (target === 'factory') return FACTORY;
  const isMapped = target === 'claude' || target === 'grok';
  return {
    ...ALL,
    ...((isMapped || hasModel) && { model: 'sonnet' }),
  };
};

describe.each(TARGETS)('the fields of a skill with a SKILL.md: %s', (target) => {
  afterEach(removeTempProjects);

  const compile = async (
    frontmatter: string,
    skill: string,
    folder = '.promptscript'
  ): Promise<string> => {
    const root = createTempProject({
      'project.prs': [
        '@meta { id: "p" syntax: "1.7.0" }',
        '@identity { """Dev.""" }',
        `@skills {\n  x: {${skill}}\n}\n`,
      ].join('\n'),
      [`${folder}/skills/x/SKILL.md`]: `---\nname: x\n${frontmatter}\n---\n\nBody.\n`,
    });
    const compiler = createProjectCompiler(root, [{ name: target, config: { version: 'full' } }], {
      resolver: { registryPath: root, skills: { universalDir: '.agents' } },
    });
    const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));
    expect(errors).toEqual([]);
    const files = [...outputs].filter(([path]) => path.endsWith('/skills/x/SKILL.md'));
    expect(files).toHaveLength(1);
    return files[0]![1].content;
  };
  // The parser refuses a key which is there twice
  const read = (content: string): unknown =>
    parseYaml(/^---\n([\s\S]*?)\n---\n/.exec(content)?.[1] ?? '');

  describe.each(['.promptscript', '.agents'])('in %s', (folder) => {
    it('should be the ones of the .prs file when both have them', async () => {
      const content = await compile(OTHER_VALUES, FIELDS, folder);

      expect(read(content)).toEqual(expected(target, true));
      expect(content).toContain('Body.');
    });

    it('should be the ones of the .prs file when the SKILL.md has none', async () => {
      const content = await compile('', FIELDS, folder);

      expect(read(content)).toEqual(expected(target, false));
    });
  });

  it('should keep an agent as it is written when both files have the same', async () => {
    const content = await compile('description: D\nagent: "a.b"', 'agent: "a.b"');

    expect(content.includes('agent: "a.b"\n')).toBe(target !== 'factory');
    expect(content).not.toContain('a-b');
  });

  it('should name the file of an agent which an alias brings', async () => {
    const isMapped = target === 'claude' || target === 'grok';
    const root = createTempProject({
      'lib.prs':
        '@meta { id: "l" syntax: "1.7.0" }\n@agents { helper: { description: "H" content: "Help." } }\n',
      'project.prs': [
        '@meta { id: "p" syntax: "1.7.0" }',
        '@use ./lib as ns',
        '@identity { """Dev.""" }',
        '@skills { x: { agent: "ns.helper" } }',
      ].join('\n'),
      '.promptscript/skills/x/SKILL.md':
        '---\nname: x\ndescription: D\nagent: ns.helper\n---\n\nBody.\n',
    });
    const compiler = createProjectCompiler(root, [{ name: target, config: { version: 'full' } }]);

    const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));

    expect(errors).toEqual([]);
    const files = [...outputs];
    const [skill] = files.filter(([path]) => path.endsWith('/skills/x/SKILL.md'));
    expect(files.some(([path]) => path.endsWith('/ns-helper.md'))).toBe(true);
    expect(skill![1].content.includes('agent: ns-helper\n')).toBe(isMapped);
  });

  it('should be the ones of the SKILL.md when the .prs file has none', async () => {
    const content = await compile('description: D\nallowed-tools: [Write]\nagent: a.b', '');

    expect(read(content)).toEqual({
      name: 'x',
      description: 'D',
      'allowed-tools': ['Write'],
      ...(target !== 'factory' && { agent: 'a.b' }),
    });
  });
});
