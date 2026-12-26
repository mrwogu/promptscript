import { describe, expect, it } from 'vitest';
import {
  CODING_TARGETS,
  type Block,
  type Program,
  type SourceLocation,
  type Value,
} from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import { formatProgram } from '../formatter-adapter.js';
import { getSkillContractWarnings } from '../skill-contract-warnings.js';
import type { FormatterClass, FormatterOutput } from '../types.js';

const loc: SourceLocation = { file: 'contracts.prs', line: 1, column: 1 };
const FILE_MARKER = 'contract-probe-from-skill-file';
const INLINE_MARKER = 'contract-probe-inline';
const PRS_MARKER = 'contract-probe-from-prs';
const LEAD_MARKER = 'contract-probe-leading-slash';

const RAW_FRONTMATTER = [
  'name: from-file',
  'description: Skill that comes from a SKILL.md file',
  'inputs:',
  '  log:',
  `    description: ${FILE_MARKER}`,
  '    type: string',
].join('\n');

function createBlock(name: string, properties: Record<string, Value>): Block {
  return {
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc },
    loc,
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
      createBlock('skills', skills),
    ],
    uses: [],
    extends: [],
    loc,
  };
}

const FROM_FILE_SKILL: Value = {
  description: 'Skill that comes from a SKILL.md file',
  content: 'skill-body-from-file',
  inputs: { log: { description: FILE_MARKER, type: 'string' } },
  __rawFrontmatter: RAW_FRONTMATTER,
};

const PRS_CONTRACT_SKILL: Value = {
  description: 'SKILL.md skill with a contract set in a .prs file',
  content: 'skill-body-prs-contract',
  outputs: { report: { description: PRS_MARKER, type: 'string' } },
  __rawFrontmatter: 'name: prs-contract',
};

const LEAD_SKILL: Value = {
  description: 'Skill whose name starts with a slash',
  content: 'skill-body-lead',
  inputs: { query: { description: LEAD_MARKER, type: 'string' } },
};

const INLINE_SKILL: Value = {
  description: 'Skill defined in a .prs file',
  content: 'skill-body-inline',
  inputs: { query: { description: INLINE_MARKER, type: 'string' } },
};

function collectContent(output: FormatterOutput): string {
  const own = output.content + (output.merge ? JSON.stringify(output.merge) : '');
  const nested = (output.additionalFiles ?? []).map((file) => collectContent(file));
  return [own, ...nested].join('\n');
}

function contractWarnings(output: FormatterOutput): string[] {
  return (output.warnings ?? [])
    .filter((warning) => warning.code === 'PS4005')
    .map((warning) => warning.message);
}

describe('skill contract warnings', () => {
  it('warns when factory drops the contract of a skill that comes from a SKILL.md file', () => {
    // Arrange
    const ast = createProgram({
      'maven-log-parser': {
        ...(FROM_FILE_SKILL as Record<string, Value>),
        outputs: { errors: { description: 'JSON list of compile errors', type: 'string' } },
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'factory', undefined);

    // Assert
    expect(warnings).toEqual([
      {
        code: 'PS4005',
        ruleName: 'target-compatibility',
        message:
          'Target "factory" does not write inputs and outputs of skill "maven-log-parser" to its skill file and will omit the contract.',
        suggestion:
          'factory accepts only a fixed set of SKILL.md frontmatter keys. Describe the expected input and output in the skill body, or compile a target that keeps the contract.',
        location: loc,
      },
    ]);
  });

  it('names only the contract keys the skill declares', () => {
    // Arrange
    const ast = createProgram({
      reporter: {
        description: 'Reports',
        content: 'body',
        outputs: { report: { description: 'The report', type: 'string' } },
        __rawFrontmatter: 'name: reporter',
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'factory', undefined);

    // Assert
    expect(warnings.map((warning) => warning.message)).toEqual([
      'Target "factory" does not write outputs of skill "reporter" to its skill file and will omit the contract.',
    ]);
  });

  it('stays quiet when claude copies the SKILL.md frontmatter', () => {
    // Arrange
    const ast = createProgram({ 'from-file': FROM_FILE_SKILL });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(warnings).toEqual([]);
  });

  it('warns when claude writes a skill defined in a .prs file without its contract', () => {
    // Arrange
    const ast = createProgram({ inline: INLINE_SKILL });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(warnings).toEqual([
      {
        code: 'PS4005',
        ruleName: 'target-compatibility',
        message:
          'Target "claude" does not write inputs of skill "inline" to its skill file and will omit the contract.',
        suggestion:
          'The contract is written only for a skill that comes from a SKILL.md file. Move the skill into a SKILL.md file, or describe the expected input and output in the skill body.',
        location: loc,
      },
    ]);
  });

  it.each([
    ['false', false],
    ['an allow-list without the skill', ['from-file']],
  ])('stays quiet for a skill excluded by includeSkills set to %s', (_label, includeSkills) => {
    // Arrange
    const ast = createProgram({ inline: INLINE_SKILL });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', {
      targetConfig: { includeSkills },
    });

    // Assert
    expect(warnings).toEqual([]);
  });

  it('warns for a skill named in the includeSkills allow-list', () => {
    // Arrange
    const ast = createProgram({ inline: INLINE_SKILL, other: INLINE_SKILL });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', {
      targetConfig: { includeSkills: ['inline'] },
    });

    // Assert
    expect(warnings.map((warning) => warning.message)).toEqual([
      'Target "claude" does not write inputs of skill "inline" to its skill file and will omit the contract.',
    ]);
  });

  it('warns for a contract key that the SKILL.md frontmatter does not declare', () => {
    // Arrange
    const ast = createProgram({
      'from-file': {
        ...(FROM_FILE_SKILL as Record<string, Value>),
        outputs: { report: { description: 'The report', type: 'string' } },
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(warnings).toEqual([
      {
        code: 'PS4005',
        ruleName: 'target-compatibility',
        message:
          'Target "claude" does not write outputs of skill "from-file" to its skill file and will omit the contract.',
        suggestion:
          'The SKILL.md frontmatter is copied as it is. Declare the contract there, or describe the expected input and output in the skill body.',
        location: loc,
      },
    ]);
  });

  it.each([
    ['has an empty key', 'name: reporter\noutputs:'],
    ['has an empty mapping', 'name: reporter\noutputs: {}'],
    ['is not a mapping', 'reporter'],
  ])('warns when the SKILL.md frontmatter %s', (_label, frontmatter) => {
    // Arrange
    const ast = createProgram({
      reporter: {
        description: 'Reports',
        content: 'body',
        outputs: { report: { description: 'The report', type: 'string' } },
        __rawFrontmatter: frontmatter,
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(warnings.map((warning) => warning.message)).toEqual([
      'Target "claude" does not write outputs of skill "reporter" to its skill file and will omit the contract.',
    ]);
  });

  it.each(['bad/../name', 'unsafe/x', '/lead'])(
    'stays quiet for the unsafe name %s that claude does not write',
    (name) => {
      // Arrange
      const ast = createProgram({ [name]: INLINE_SKILL });

      // Act
      const warnings = getSkillContractWarnings(ast, 'claude', undefined);

      // Assert
      expect(warnings).toEqual([]);
    }
  );

  it('warns for an unsafe name that github still writes', () => {
    // Arrange
    const ast = createProgram({ '/lead': INLINE_SKILL });

    // Act
    const warnings = getSkillContractWarnings(ast, 'github', undefined);

    // Assert
    expect(warnings.map((warning) => warning.message)).toEqual([
      'Target "github" does not write inputs of skill "/lead" to its skill file and will omit the contract.',
    ]);
  });

  it('ignores skills without a contract', () => {
    // Arrange
    const ast = createProgram({
      plain: { description: 'No contract', content: 'body' },
      empty: { description: 'Empty contract', content: 'body', inputs: {}, outputs: {} },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'factory', undefined);

    // Assert
    expect(warnings).toEqual([]);
  });

  it.each([
    ['adds', { query: { description: 'The query', type: 'string' } }, 'inputs.query'],
    ['changes', { log: { description: 'Another log', type: 'string' } }, 'inputs.log'],
  ])('names a contract field that a .prs file %s', (_name, fields, part) => {
    // Arrange
    const skill = FROM_FILE_SKILL as Record<string, Value>;
    const ast = createProgram({
      'from-file': { ...skill, inputs: { ...(skill['inputs'] as object), ...fields } },
    });

    // Act
    const output = formatProgram(new BUILTIN_FORMATTERS.claude(), ast, undefined);
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(collectContent(output)).not.toContain(Object.values(fields)[0]!.description);
    expect(warnings.map((warning) => warning.message)).toEqual([
      `Target "claude" does not write ${part} of skill "from-file" to its skill file and will omit that part of the contract.`,
    ]);
  });

  const typeNode = (kind: string, constraints?: Record<string, Value>): Value => ({
    type: 'TypeExpression',
    kind,
    loc: { ...loc },
    ...(constraints ? { constraints } : {}),
  });

  it.each<[string, Record<string, Value>, string]>([
    ['an unquoted type', { type: typeNode('string') }, 'type: string'],
    [
      'an enum',
      { type: typeNode('enum', { options: ['a', 'b'] }) },
      'type: enum\n    options: [a, b]',
    ],
    ['a range', { type: typeNode('range', { min: 1, max: 5 }) }, 'type: number'],
    ['outer spaces in a description', { description: 'M' }, 'description: "M "'],
  ])('accepts %s set in a .prs file', (_label, declared, written) => {
    // Arrange
    const ast = createProgram({
      reporter: {
        description: 'Reports',
        content: 'body',
        inputs: { m: declared },
        __rawFrontmatter: `name: reporter\ninputs:\n  m:\n    ${written}`,
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(warnings).toEqual([]);
  });

  it('warns for enum options which the SKILL.md frontmatter does not have', () => {
    // Arrange
    const ast = createProgram({
      reporter: {
        description: 'Reports',
        content: 'body',
        inputs: { m: { type: typeNode('enum', { options: ['a', 'b'] }) } },
        __rawFrontmatter: 'name: reporter\ninputs:\n  m:\n    type: enum\n    options: [a]',
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(warnings).toHaveLength(1);
  });

  it('accepts a SKILL.md field that relies on the default type and description', () => {
    // Arrange
    const ast = createProgram({
      reporter: {
        description: 'Reports',
        content: 'body',
        inputs: { log: { description: '', type: 'string' } },
        __rawFrontmatter: 'name: reporter\ninputs:\n  log: {}',
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(warnings).toEqual([]);
  });

  it.each([
    ['a number for a string field', 'string', '5', '5'],
    ['a string for a number field', 'number', '"7"', 7],
    ['a string for a boolean field', 'boolean', '"true"', true],
    ['an empty default', 'string', '', null],
    ['a default kept as a .prs file set it', 'number', '"3"', '3'],
  ])('accepts %s in the SKILL.md frontmatter', (_label, type, written, resolved) => {
    // Arrange
    const ast = createProgram({
      reporter: {
        description: 'Reports',
        content: 'body',
        inputs: { log: { description: '', type, default: resolved } },
        __rawFrontmatter: `name: reporter\ninputs:\n  log:\n    type: ${type}\n    default: ${written}`,
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(warnings).toEqual([]);
  });

  it('does not read the frontmatter of a skill without a contract', () => {
    // Arrange
    const ast = createProgram({
      reporter: { description: 'Reports', content: 'body', __rawFrontmatter: 'name: *none' },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'claude', undefined);

    // Assert
    expect(warnings).toEqual([]);
  });

  it('warns for a skill whose name starts with two underscores', () => {
    // Arrange
    const ast = createProgram({ __review: INLINE_SKILL });

    // Act
    const output = formatProgram(new BUILTIN_FORMATTERS.claude(), ast, undefined);

    // Assert
    expect(collectContent(output)).toContain('__review');
    expect(contractWarnings(output)).toHaveLength(1);
  });

  it('counts a contract field whose name starts with two underscores', () => {
    // Arrange
    const ast = createProgram({
      reporter: {
        description: 'Reports',
        content: 'body',
        inputs: { __request: { description: 'The request', type: 'string' } },
        __rawFrontmatter: 'name: reporter',
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'factory', undefined);

    // Assert
    expect(warnings.map((warning) => warning.message)).toEqual([
      'Target "factory" does not write inputs of skill "reporter" to its skill file and will omit the contract.',
    ]);
  });

  it('ignores a contract that holds only compiler metadata', () => {
    // Arrange
    const ast = createProgram({
      reporter: {
        description: 'Reports',
        content: 'body',
        inputs: { __layerTrace: [] },
        __rawFrontmatter: 'name: reporter',
      },
    });

    // Act
    const warnings = getSkillContractWarnings(ast, 'factory', undefined);

    // Assert
    expect(warnings).toEqual([]);
  });

  it('leaves targets and versions without skill output to the resource warnings', () => {
    // Arrange
    const ast = createProgram({ 'from-file': FROM_FILE_SKILL, inline: INLINE_SKILL });

    // Act
    const noSkillVersion = getSkillContractWarnings(ast, 'cursor', { version: 'modern' });
    const unknownTarget = getSkillContractWarnings(ast, 'my-custom-target', undefined);

    // Assert
    expect(noSkillVersion).toEqual([]);
    expect(unknownTarget).toEqual([]);
  });

  it('ignores a program without a skills block', () => {
    // Arrange
    const ast: Program = { type: 'Program', blocks: [], uses: [], extends: [], loc };

    // Act
    const warnings = getSkillContractWarnings(ast, 'factory', undefined);

    // Assert
    expect(warnings).toEqual([]);
  });

  it('ignores a skills block without entries', () => {
    // Arrange
    const ast: Program = {
      type: 'Program',
      blocks: [
        { type: 'Block', name: 'skills', content: { type: 'TextContent', value: 'x', loc }, loc },
      ],
      uses: [],
      extends: [],
      loc,
    };

    // Act
    const warnings = getSkillContractWarnings(ast, 'factory', undefined);

    // Assert
    expect(warnings).toEqual([]);
  });

  it.each([
    ['every skill', undefined],
    ['no skill', false],
    ['an allow-list', ['from-file']],
  ])('never drops a skill contract silently with includeSkills for %s', (_label, includeSkills) => {
    for (const target of CODING_TARGETS) {
      const formatterClass = BUILTIN_FORMATTERS[target] as FormatterClass;
      for (const version of [undefined, ...Object.keys(formatterClass.getSupportedVersions())]) {
        // Arrange
        const formatter = new formatterClass();
        const ast = createProgram({
          'from-file': FROM_FILE_SKILL,
          'prs-contract': PRS_CONTRACT_SKILL,
          inline: INLINE_SKILL,
          '/lead': LEAD_SKILL,
        });
        const targetConfig = includeSkills === undefined ? undefined : { includeSkills };

        // Act
        const output = formatProgram(formatter, ast, { version, targetConfig });

        // Assert
        const content = collectContent(output);
        const warned = contractWarnings(output);
        const cases = [
          { skill: 'from-file', body: 'skill-body-from-file', marker: FILE_MARKER },
          { skill: 'prs-contract', body: 'skill-body-prs-contract', marker: PRS_MARKER },
          { skill: 'inline', body: 'skill-body-inline', marker: INLINE_MARKER },
          { skill: '/lead', body: 'skill-body-lead', marker: LEAD_MARKER },
        ];
        for (const { skill, body, marker } of cases) {
          const label = `${target} ${version} skill "${skill}"`;
          const skillWritten = content.includes(body);
          const contractWritten = content.includes(marker);
          const warnedForSkill = warned.some((message) => message.includes(`skill "${skill}"`));
          if (skillWritten) {
            expect(
              contractWritten || warnedForSkill,
              `${label} dropped its contract silently`
            ).toBe(true);
            expect(contractWritten && warnedForSkill, `${label} false warning`).toBe(false);
          } else {
            expect(warnedForSkill, `${label} warned although no skill file is written`).toBe(false);
          }
        }
      }
    }
  });
});
