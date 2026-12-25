import { describe, expect, it } from 'vitest';
import { TARGET_CAPABILITIES } from '@promptscript/core';
import type { Program, SourceLocation, Value } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import { formatProgram } from '../formatter-adapter.js';
import { getSkillInvocationWarnings } from '../skill-invocation-warnings.js';
import type { FormatOptions, FormatterOutput, FormatterWarning } from '../types.js';

type Target = keyof typeof BUILTIN_FORMATTERS;

const loc: SourceLocation = { file: 'skills.prs', line: 1, column: 1 };

function program(skills: Record<string, Value>): Program {
  return {
    type: 'Program',
    blocks: [
      {
        type: 'Block',
        name: 'skills',
        content: { type: 'ObjectContent', properties: skills, loc },
        loc,
      },
    ],
    uses: [],
    extends: [],
    loc,
  };
}

function format(
  target: Target,
  skill: Record<string, Value>,
  options: FormatOptions = {}
): FormatterOutput {
  const ast = program({ deploy: { description: 'Deploy.', content: 'Do it.', ...skill } });
  const formatter = new BUILTIN_FORMATTERS[target]();
  return formatProgram(formatter, ast, { version: 'full', ...options });
}

/** The files of the skill, by their path in its directory. */
function skillFiles(
  target: Target,
  skill: Record<string, Value>,
  options?: FormatOptions
): Record<string, string> {
  const files = (format(target, skill, options).additionalFiles ?? []).flatMap((file) => [
    file,
    ...(file.additionalFiles ?? []),
  ]);
  return Object.fromEntries(
    files
      .filter(({ path }) => path.includes('skills/deploy/'))
      .map(({ path, content }) => [path.split('skills/deploy/')[1], content])
  );
}

/** The frontmatter lines which the settings add. */
function addedLines(target: Target, skill: Record<string, Value>): string[] {
  const lines = (fields: Record<string, Value>): string[] => {
    const files = skillFiles(target, fields);
    return (files['SKILL.md'] ?? files['skill.md'] ?? '').split('\n');
  };
  const plain = lines({});
  expect(plain.length).toBeGreaterThan(1);
  return lines(skill).filter((line) => !plain.includes(line));
}

function invocationWarnings(
  target: Target,
  skill: Record<string, Value>,
  options: FormatOptions = {}
): FormatterWarning[] {
  const { warnings = [] } = format(target, skill, options);
  return warnings.filter(({ message }) => message.includes('"deploy"'));
}

describe('skill invocation warnings', () => {
  it('should say that Grok hides the skill from the model too', () => {
    expect(invocationWarnings('grok', { userInvocable: false })).toEqual([
      {
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message:
          'Target "grok" hides a skill with "userInvocable: false" from the user and from the model, so nothing can use: "deploy".',
        suggestion:
          'Remove "userInvocable" to use the skill in Grok Build, or leave the skill out with "includeSkills" of the target.',
        location: loc,
      },
    ]);
  });

  it('should read the frontmatter of a SKILL.md', () => {
    const warnings = invocationWarnings('grok', {
      __rawFrontmatter: 'name: deploy\ndescription: Deploy.\nuser-invocable: false',
    });

    expect(warnings).toHaveLength(1);
  });

  it.each<[string, Record<string, Value>, FormatOptions]>([
    ['a skill for the user', { userInvocable: true }, {}],
    ['a skill without the field', {}, {}],
    ['a file without the key', { __rawFrontmatter: 'name: deploy' }, {}],
    ['a file with broken YAML', { __rawFrontmatter: 'name: [' }, {}],
    ['a file with an unknown alias', { __rawFrontmatter: 'name: *none' }, {}],
    ['a file without keys', { __rawFrontmatter: 'deploy' }, {}],
    ['a version without skills', { userInvocable: false }, { version: 'multifile' }],
    ['no skills', { userInvocable: false }, { targetConfig: { includeSkills: false } }],
    ['other skills', { userInvocable: false }, { targetConfig: { includeSkills: ['other'] } }],
  ])('should not warn for %s', (_name, skill, options) => {
    expect(invocationWarnings('grok', skill, options)).toEqual([]);
  });

  it('should not warn for a block with only a text', () => {
    const ast = program({});
    ast.blocks[0]!.content = { type: 'TextContent', value: 'Use the skills.', loc };

    const { warnings } = formatProgram(new BUILTIN_FORMATTERS.grok(), ast, { version: 'full' });

    expect(warnings).toBeUndefined();
  });

  it('should not warn without skills or for an unknown target', () => {
    const ast = program({ deploy: { userInvocable: false } });

    expect(getSkillInvocationWarnings({ ...ast, blocks: [] }, 'kiro')).toEqual([]);
    expect(getSkillInvocationWarnings(ast, 'unknown')).toEqual([]);
    expect(getSkillInvocationWarnings(ast, 'kiro')).toHaveLength(1);
  });

  it('should name all skills in one warning', () => {
    const skill = { description: 'D.', content: 'C.', disableModelInvocation: true };
    const formatter = new BUILTIN_FORMATTERS.gemini();

    const { warnings } = formatProgram(formatter, program({ a: skill, b: skill, c: {} }), {
      version: 'full',
    });

    expect(warnings).toHaveLength(1);
    expect(warnings?.[0]?.message).toBe(
      'Target "gemini" has no documented field for "disableModelInvocation: true", so the model can use: "a", "b".'
    );
  });
});

describe('who can start a skill', () => {
  const MODEL = ['disable-model-invocation: true'];
  const USER = ['user-invocable: false'];
  const POLICY =
    '# promptscript-generated: static | source: disableModelInvocation | target: codex\n' +
    'policy:\n  allow_implicit_invocation: false\n';

  /** The lines for `disableModelInvocation: true` and `userInvocable: false`. */
  const WRITTEN: Partial<Record<Target, [string[], string[]]>> = {
    claude: [MODEL, USER],
    codebuddy: [MODEL, USER],
    'command-code': [MODEL, USER],
    crush: [[...MODEL, 'user-invocable: true'], USER],
    factory: [MODEL, USER],
    github: [MODEL, USER],
    grok: [MODEL, USER],
    'mistral-vibe': [MODEL, USER],
    openclaw: [MODEL, USER],
    pochi: [MODEL, USER],
    'qwen-code': [MODEL, USER],
    windsurf: [['triggers: [user]'], ['triggers: [model]']],
    codex: [MODEL, []],
    cursor: [MODEL, []],
    opencode: [MODEL, []],
    pi: [MODEL, []],
    // Writes the same file as Codex and Cursor
    amp: [MODEL, []],
  };
  const NO_MODEL_WARNING = Object.keys(WRITTEN).filter((target) => target !== 'amp');
  const NO_USER_WARNING = [
    ...Object.entries(WRITTEN).flatMap(([target, [, user]]) => (user.length > 0 ? [target] : [])),
    // A skill is a command of GitLab Duo only when its metadata says so
    'gitlab-duo',
  ].filter((target) => target !== 'grok');

  const TARGETS = Object.entries(TARGET_CAPABILITIES)
    .filter(([, { resources }]) => resources.some(({ kind }) => kind === 'skills'))
    .map(([target]) => target as Target);

  it.each(TARGETS)('should be in the skill file or in a warning of %s', (target) => {
    const [model, user] = WRITTEN[target] ?? [[], []];

    expect(addedLines(target, { disableModelInvocation: true })).toEqual(model);
    expect(addedLines(target, { userInvocable: false })).toEqual(user);
    expect(invocationWarnings(target, { disableModelInvocation: true })).toHaveLength(
      NO_MODEL_WARNING.includes(target) ? 0 : 1
    );
    expect(invocationWarnings(target, { userInvocable: false })).toHaveLength(
      NO_USER_WARNING.includes(target) ? 0 : 1
    );
  });

  it.each(TARGETS)('should not change for the default values of %s', (target) => {
    const skill = { disableModelInvocation: false, userInvocable: true };
    // Claude Code writes the default, and Crush has the other default
    const isWritten = ['claude', 'grok', 'crush'].includes(target);

    expect(addedLines(target, skill)).toEqual(isWritten ? ['user-invocable: true'] : []);
    expect(invocationWarnings(target, skill)).toEqual([]);
  });

  it('should be the same in the skill files which targets share', () => {
    const skill = { disableModelInvocation: true, userInvocable: false };
    const cursor = skillFiles('cursor', skill)['SKILL.md'];
    const shared = { targetConfig: { skillBaseDir: '.agents/skills' } };

    expect(cursor).toContain('disable-model-invocation: true\n---');
    expect(skillFiles('codex', skill)['SKILL.md']).toBe(cursor);
    expect(skillFiles('amp', skill)['SKILL.md']).toBe(cursor);
    expect(skillFiles('kiro', skill, shared)['SKILL.md']).toBe(cursor);
  });

  it('should keep the frontmatter of a SKILL.md', () => {
    const raw = 'name: deploy\ndescription: D\ndisable-model-invocation: true';
    const content = `---\n${raw}\n---\n\nDo it.\n`;

    expect(skillFiles('cursor', { __rawFrontmatter: raw })).toEqual({ 'SKILL.md': content });
    expect(skillFiles('codex', { __rawFrontmatter: raw })).toEqual({
      'SKILL.md': content,
      'agents/openai.yaml': POLICY,
    });
    expect(invocationWarnings('kiro', { __rawFrontmatter: raw })).toHaveLength(1);
  });

  describe('for Codex', () => {
    const own = (content: string): Record<string, Value> => ({
      disableModelInvocation: true,
      resources: [{ relativePath: 'agents/openai.yaml', content }],
    });

    it('should be the policy in agents/openai.yaml', () => {
      expect(skillFiles('codex', { disableModelInvocation: true })['agents/openai.yaml']).toBe(
        POLICY
      );
      expect(skillFiles('codex', {})).not.toHaveProperty(['agents/openai.yaml']);
      expect(skillFiles('cursor', { disableModelInvocation: true })).not.toHaveProperty([
        'agents/openai.yaml',
      ]);
    });

    it('should let the file be removed when the skill is for the model again', () => {
      const { additionalFiles } = format('codex', {});

      expect(additionalFiles?.[0]?.managedOutputFiles).toEqual([
        '.agents/skills/deploy/agents/openai.yaml',
      ]);
    });

    it('should keep the file of the skill and warn when it has no policy', () => {
      const content = 'interface:\n  display_name: Deploy\n';

      expect(skillFiles('codex', own(content))['agents/openai.yaml']).toBe(content);
      expect(invocationWarnings('codex', own(content))).toMatchObject([
        { message: expect.stringContaining('agents/openai.yaml'), code: 'PS4002' },
      ]);
    });

    it('should not warn when the file of the skill has the policy', () => {
      const content = 'policy:\n  allow_implicit_invocation: false\n';

      expect(invocationWarnings('codex', own(content))).toEqual([]);
    });
  });

  describe('for Crush', () => {
    it('should make a SKILL.md which is hidden from the model a command', () => {
      const raw = 'name: deploy\ndescription: D\ndisable-model-invocation: true';
      const hidden = `${raw}\nuser-invocable: false`;

      expect(skillFiles('crush', { __rawFrontmatter: raw })['SKILL.md']).toContain(
        `${raw}\nuser-invocable: true\n---`
      );
      expect(skillFiles('crush', { __rawFrontmatter: hidden })['SKILL.md']).toContain(
        `${hidden}\n---`
      );
    });
  });

  describe('in the directory which targets share', () => {
    const RAW = 'name: deploy\ndescription: D';
    const hiddenModel: Value = `${RAW}\ndisable-model-invocation: true`;
    const hiddenUser: Value = `${RAW}\nuser-invocable: false`;

    it.each<[Target, Record<string, Value>, string]>([
      ['windsurf', { disableModelInvocation: true }, '"triggers"'],
      ['windsurf', { userInvocable: false }, '"triggers"'],
      ['windsurf', { __rawFrontmatter: hiddenModel }, '"triggers"'],
      ['crush', { disableModelInvocation: true }, '"user-invocable: true"'],
      ['crush', { __rawFrontmatter: hiddenModel }, '"user-invocable: true"'],
      ['qwen-code', { userInvocable: false }, '"user-invocable: false"'],
      ['codebuddy', { userInvocable: false }, '"user-invocable: false"'],
    ])('should warn that %s does not get %o', (target, skill, field) => {
      for (const skillBaseDir of ['.agents/skills', './.agents/skills/']) {
        const messages = invocationWarnings(target, skill, { targetConfig: { skillBaseDir } });

        expect(messages).toMatchObject([
          { code: 'PS4002', message: expect.stringContaining(`needs ${field}`) },
        ]);
      }
    });

    it.each<[Target, Record<string, Value>, string]>([
      ['qwen-code', { disableModelInvocation: true }, '.agents/skills'],
      ['qwen-code', { __rawFrontmatter: hiddenUser }, '.agents/skills'],
      ['qwen-code', { userInvocable: false }, '.qwen/other'],
      ['crush', { userInvocable: false }, '.agents/skills'],
      ['crush', { __rawFrontmatter: `${hiddenModel}\nuser-invocable: true` }, '.agents/skills'],
      ['windsurf', { __rawFrontmatter: `${hiddenModel}\ntriggers: [user]` }, '.agents/skills'],
      ['claude', { userInvocable: false }, '.agents/skills'],
      ['gitlab-duo', { userInvocable: false }, '.agents/skills'],
    ])('should not warn when %s has %o', (target, skill, skillBaseDir) => {
      expect(invocationWarnings(target, skill, { targetConfig: { skillBaseDir } })).toEqual([]);
    });
  });

  describe('for Windsurf', () => {
    it.each([
      ['disable-model-invocation: true', '[user, model]', ['disableModelInvocation: true']],
      ['disable-model-invocation: true', 'user model', ['disableModelInvocation: true']],
      ['user-invocable: false', '[user]', ['userInvocable: false']],
      ['disable-model-invocation: true', '[user]', []],
      ['user-invocable: false', 'model', []],
      ['license: MIT', '[model]', []],
      ['user-invocable: false\ndisable-model-invocation: true', '[]', []],
    ])('should warn when the triggers of the skill differ: %s, %s', (line, triggers, settings) => {
      const raw = `name: deploy\ndescription: D\n${line}\ntriggers: ${triggers}`;

      const messages = invocationWarnings('windsurf', { __rawFrontmatter: raw });

      expect(messages.map(({ message }) => /instead of "([^"]+)"/.exec(message)?.[1])).toEqual(
        settings
      );
    });

    it('should be added to the frontmatter of a SKILL.md without triggers', () => {
      const raw = 'name: deploy\ndescription: D\ndisable-model-invocation: true';
      const withTriggers = `${raw}\ntriggers: [user, model]`;

      expect(skillFiles('windsurf', { __rawFrontmatter: raw })['SKILL.md']).toContain(
        `${raw}\ntriggers: [user]\n---`
      );
      expect(skillFiles('windsurf', { __rawFrontmatter: withTriggers })['SKILL.md']).toContain(
        `${withTriggers}\n---`
      );
    });

    it('should warn about a skill which nobody can start', () => {
      const skill = { disableModelInvocation: true, userInvocable: false };

      expect(addedLines('windsurf', skill)).toEqual(['triggers: [user]']);
      expect(invocationWarnings('windsurf', skill)).toHaveLength(1);
    });
  });
});
