import { describe, expect, it } from 'vitest';
import { CODING_TARGETS, type Program, type SourceLocation, type Value } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import { formatProgram } from '../formatter-adapter.js';
import { getSkillNameWarnings } from '../skill-name-warnings.js';
import type { FormatterClass, FormatterOutput } from '../types.js';

const loc: SourceLocation = { file: 'names.prs', line: 1, column: 1 };
const UNSAFE_NAMES = ['bad/../name', '..', 'unsafe/x', '/lead', 'back\\slash'];

function skill(body: string): Value {
  return {
    description: 'Probe',
    content: body,
    resources: [
      { relativePath: 'scripts/run.sh', content: body },
      { relativePath: 'references/notes.md', content: body },
    ],
  };
}

function createProgram(skills: Record<string, Value>): Program {
  return {
    type: 'Program',
    blocks: [
      {
        type: 'Block',
        name: 'identity',
        content: { type: 'TextContent', value: 'Probe.', loc },
        loc,
      },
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

function collectContent(output: FormatterOutput): string {
  const own = output.content + (output.merge ? JSON.stringify(output.merge) : '');
  return [own, ...(output.additionalFiles ?? []).map(collectContent)].join('\n');
}

function nameWarnings(output: FormatterOutput): string[] {
  return (output.warnings ?? [])
    .map((warning) => warning.message)
    .filter((message) => message.includes('not safe for a file path'));
}

describe('skill name warnings', () => {
  it.each(['claude', 'github'])('names the skill that %s does not write', (target) => {
    // Arrange
    const ast = createProgram({ good: skill('ok'), 'bad/../name': skill('lost') });

    // Act
    const warnings = getSkillNameWarnings(ast, target, undefined);

    // Assert
    expect(warnings).toEqual([
      {
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message: `Target "${target}" does not write skill "bad/../name", because its name is not safe for a file path.`,
        suggestion: 'Rename the skill. Use letters, digits and hyphens, without "/", "\\" or "..".',
        location: loc,
      },
    ]);
  });

  it.each([
    ['false', false],
    ['an allow-list without the skill', ['good']],
  ])('stays quiet for a skill excluded by includeSkills set to %s', (_label, includeSkills) => {
    // Arrange
    const ast = createProgram({ 'bad/../name': skill('lost') });

    // Act
    const warnings = getSkillNameWarnings(ast, 'claude', { targetConfig: { includeSkills } });

    // Assert
    expect(warnings).toEqual([]);
  });

  it('ignores a program without skills and an entry that is not a skill', () => {
    // Arrange
    const empty: Program = { type: 'Program', blocks: [], uses: [], extends: [], loc };
    const textEntry = createProgram({ 'a/b': 'text' });

    // Act
    const warnings = [empty, textEntry].flatMap((ast) =>
      getSkillNameWarnings(ast, 'claude', undefined)
    );

    // Assert
    expect(warnings).toEqual([]);
  });

  it('skips and reports an unsafe name on every target that writes skills', () => {
    let targetsWithSkills = 0;
    for (const target of CODING_TARGETS) {
      const formatterClass = BUILTIN_FORMATTERS[target] as FormatterClass;
      for (const version of [undefined, ...Object.keys(formatterClass.getSupportedVersions())]) {
        // Arrange
        const label = `${target} ${version}`;
        const ast = createProgram({
          good: skill('body-of-the-safe-skill'),
          ...Object.fromEntries(
            UNSAFE_NAMES.map((name) => [name, skill('body-of-an-unsafe-skill')])
          ),
        });

        // Act
        const output = formatProgram(new formatterClass(), ast, { version });

        // Assert
        const content = collectContent(output);
        // Some versions without skill files put the references into the main file
        const writesSkills = (output.additionalFiles ?? []).some((file) =>
          file.content.includes('body-of-the-safe-skill')
        );
        if (writesSkills) {
          targetsWithSkills++;
          expect(content, label).not.toContain('body-of-an-unsafe-skill');
        }
        expect(nameWarnings(output), label).toEqual(
          writesSkills
            ? UNSAFE_NAMES.map(
                (name) =>
                  `Target "${target}" does not write skill ${JSON.stringify(name)}, because its name is not safe for a file path.`
              )
            : []
        );
      }
    }
    expect(targetsWithSkills).toBeGreaterThan(0);
  });
});
