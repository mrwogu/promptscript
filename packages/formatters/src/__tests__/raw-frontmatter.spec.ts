import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import type { Program, SourceLocation, Value } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import { formatProgram } from '../formatter-adapter.js';
import { blockFrontmatter } from '../raw-frontmatter.js';

type Target = keyof typeof BUILTIN_FORMATTERS;

const TARGETS = Object.keys(BUILTIN_FORMATTERS) as Target[];
const loc: SourceLocation = { file: 'skills.prs', line: 1, column: 1 };

/** The frontmatter which a target writes for a skill with a SKILL.md, or undefined without skills. */
function written(target: Target, raw: string, skill: Record<string, Value> = {}): unknown {
  const properties: Record<string, Value> = {
    deploy: { description: 'd', content: 'Do it.', ...skill, __rawFrontmatter: raw },
  };
  const ast: Program = {
    type: 'Program',
    blocks: [
      { type: 'Block', name: 'skills', content: { type: 'ObjectContent', properties, loc }, loc },
    ],
    uses: [],
    extends: [],
    loc,
  };
  const formatter = new BUILTIN_FORMATTERS[target]();
  const { additionalFiles = [] } = formatProgram(formatter, ast, { version: 'full' });
  const file = additionalFiles.find(({ path }) => /skills\/deploy\/[^/]+$/.test(path));
  if (!file) return undefined;
  const lines = file.content.split('\n');
  return parseYaml(lines.slice(1, lines.indexOf('---', 1)).join('\n'));
}

describe('the frontmatter of a SKILL.md in another form', () => {
  const FIELDS = [
    'name: deploy',
    'description: d',
    'license: MIT',
    'params: { a: { type: string } }',
  ];
  const HIDDEN = ['disable-model-invocation: true', 'user-invocable: false', 'model: gpt-5'];
  const block = [...FIELDS, ...HIDDEN].join('\n');

  it.each(TARGETS)('should be read as its fields: %s', (target) => {
    const flow = `{ ${[...FIELDS, ...HIDDEN].join(', ')} }`;
    // GitHub writes the frontmatter as it is
    const expected = written(target, block);

    expect(written(target, flow)).toEqual(expected);
    expect(written(target, `# Skill\n${flow.replace(', license', ',\n  license')} # end`)).toEqual(
      expected
    );
    expect(written(target, `${block}\n...`)).toEqual(expected);
  });

  it.each(TARGETS)('should read keys and values in quotes without a space: %s', (target) => {
    const json = '{"name":"deploy","description":"d: e","user-invocable":false}';
    const fields = 'name: deploy\ndescription: "d: e"\nuser-invocable: false';

    expect(written(target, json)).toEqual(written(target, fields));
  });

  it.each(['claude', 'grok', 'codex', 'factory'] as const)(
    'should get the fields of a .prs file: %s',
    (target) => {
      const skill = { model: 'sonnet', agent: 'team.reviewer', allowedTools: ['Read'] };
      const fields = written(target, 'name: deploy\ndescription: d', skill);

      expect(written(target, '{ name: deploy, description: d }', skill)).toEqual(fields);
      expect(written(target, 'name: deploy\ndescription: d\n...\n# end', skill)).toEqual(fields);
    }
  );
});

describe('blockFrontmatter', () => {
  it('should write each field on its own line, with the text of its value', () => {
    const raw = `{ name: s, "a b":1.10, tags: [x,
'y'], file: {{file}}, metadata: &m { owner: me }, empty, text: "a

b", none: }`;

    expect(blockFrontmatter(raw)).toBe(
      `name: s
"a b": 1.10
tags: [x,
  'y']
file: {{file}}
metadata: &m { owner: me }
empty:
text: "a
  
  b"
none:`
    );
    expect(parseYaml(blockFrontmatter(raw))).toEqual(parseYaml(raw));
  });

  it.each([
    'name: s # why\n\n# more\ndescription: "d"',
    'description: |\n  ...\n  { a }\nname: s',
    '{ [a]: b, name: s }',
    '{ name: s, name: t }',
    '[a, b]',
    '',
  ])('should keep %j', (raw) => {
    expect(blockFrontmatter(raw)).toBe(raw);
  });
});
