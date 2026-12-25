import { describe, expect, it } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const BASE = `@meta { id: "t" syntax: "1.6.0" }
@context { map: { type: "TYPE" tags: ["a"] } }
@guards {
  low: { applyTo: ["*.ts"] content: "Low" }
  top: { type: "TYPE" requires: ["low"] content: "Top" }
}
@skills {
  r: {
    type: "TYPE"
    description: "O"
    params: { type: "TYPE" a: "1" }
    inputs: { a: { description: "A" } }
    metadata: { type: "TYPE" k: "1" }
  }
}
`;

/** The program as text, with the type replaced by a word. */
async function program(type: string, statement: string): Promise<string> {
  const text = `${BASE}${statement}\n`.replaceAll('TYPE', type);
  const fs = new VirtualFileSystem({ 'project.prs': text });
  const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');
  expect(errors).toEqual([]);
  return JSON.stringify(canonicalAst);
}

describe.each([
  'TextContent',
  'ObjectContent',
  'ArrayContent',
  'MixedContent',
  'TypeExpression',
  'TemplateExpression',
])('a map with the field type: "%s", as in the CLI resolver', (type) => {
  it.each([
    '@extend context.map { tags: ["b"] }',
    '@extend context.map { """Text""" }\n@extend context.map { b: "2" }',
    '@extend skills.r { description: "N" }',
    '@extend skills { r: { description: "N" } }',
    '@extend skills { s: { type: "TYPE" description: "New" } }',
    '@extend skills.r { params: { b: "2" } metadata: { j: "2" } }',
    '@extend skills.r.inputs { b: { description: "B" } }',
    '@extend skills.r.metadata { j: "2" }',
    '@extend skills.r.metadata { """Text""" j: "2" }\n@extend skills.r.metadata { l: "3" }',
  ])('should resolve like any other type: %s', async (statement) => {
    // A word of the same length keeps the columns
    const word = 'x'.repeat(type.length);

    const other = await program(word, statement);

    expect(other).toContain('__resolvedRequires');
    // The nodes of the program have the type too, so compare them without it
    const withoutType = (text: string): string => text.replaceAll(`"${type}"`, `"${word}"`);
    expect(withoutType(await program(type, statement))).toBe(withoutType(other));
  });

  it('should keep the fields of the skill', async () => {
    const text = await program(type, '@extend skills.r { license: "MIT" }');

    expect(text).toContain(
      `"type":"${type}","description":"O","params":{"type":"${type}","a":"1"}`
    );
  });
});

describe('a type expression of the parser', () => {
  it.each(['string', '{{name}}'])('should be no skill: %s', async (value) => {
    const text = `${BASE}@extend skills { r: ${value} }\n`;
    const fs = new VirtualFileSystem({ 'project.prs': text });

    const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors[0]?.message).toContain("Skill 'r' extension must use named object fields");
  });
});
