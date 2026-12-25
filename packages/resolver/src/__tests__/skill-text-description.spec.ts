import { describe, expect, it } from 'vitest';
import { TEXT_PARTS, type CanonicalProgram, type TextPart } from '@promptscript/core';
import { blockEntry, useSkillProject } from './skill-project.js';

const META = '@meta { id: "t" syntax: "1.7.0" }';
const SKILL_MD = '---\nname: demo\ndescription: Native\nlicense: MIT\n---\n\nBody.\n';

/** The part of the frontmatter which holds the description. */
function descriptionPart(ast: CanonicalProgram | undefined): TextPart | undefined {
  const entry = ast?.blocks
    .find((block) => block.name === 'skills')
    ?.body.entries.find((item) => item.type === 'FieldEntry' && item.name === 'demo');
  const skill = entry?.type === 'FieldEntry' ? entry.value : undefined;
  const fields = skill?.type === 'ObjectValueNode' ? skill.fields : [];
  const raw = fields.find((field) => field.name === '__rawFrontmatter')?.value;
  return raw?.loc[TEXT_PARTS]?.find((part) => part.text.startsWith('"'));
}

describe('a description of a skill which is a text block', () => {
  const project = useSkillProject();

  it.each([
    ['by name', '@skills { demo: { description: """New D""" } }', '"New D"', 2],
    [
      'by path',
      '@skills { demo: { } }\n@extend skills.demo.description { """New D""" }',
      '"New D"',
      3,
    ],
    [
      'with several lines',
      '@skills { demo: { description: """\n  One\n  Two\n""" } }',
      String.raw`"One\nTwo"`,
      3,
    ],
    [
      'after an append',
      '@skills { demo: { description: """One""" } }\n@extend skills.demo.description { """Two""" }',
      String.raw`"One\n\nTwo"`,
      2,
    ],
  ])('should be in the frontmatter with its place: %s', async (_name, source, text, line) => {
    const { ast, errors } = await project.resolve({
      '.promptscript/skills/demo/SKILL.md': SKILL_MD,
      'project.prs': `${META}\n${source}\n`,
    });

    expect(errors).toEqual([]);
    expect(blockEntry(ast, 'skills', 'demo')['__rawFrontmatter']).toContain(`description: ${text}`);
    const part = descriptionPart(ast);
    expect(part?.text).toBe(text);
    expect(part?.loc).toMatchObject({ file: project.path('project.prs'), line });
    expect(part?.from?.part.text).toBe(JSON.parse(text));
  });
});
