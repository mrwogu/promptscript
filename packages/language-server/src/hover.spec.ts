import { EDITOR_CATALOGUE } from '@promptscript/core';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { MarkupContent } from 'vscode-languageserver';
import { describe, expect, it } from 'vitest';
import { hoverAt, withWhoSet } from './hover.js';

const TEXT = `@use ./base as b
@guards {
  globs: ["globs"]
  api: {
    paths: ["x"]
    constructor: 1
  }
  @header "T"
}
@extend skills.review {
  description: "x"
}
@custom {
  """
  @guards
  """
}
`;

/** The hover `shift` characters behind the start of `word` in the line with `line`. */
function hover(line: string, word: string, shift = 1, text = TEXT) {
  const document = TextDocument.create('file:///a.prs', 'promptscript', 1, text);
  const offset = text.indexOf(word, text.indexOf(line)) + shift;
  const found = hoverAt(document, document.positionAt(offset));
  return (
    found && { text: (found.contents as MarkupContent).value, on: document.getText(found.range) }
  );
}

const blockText = (name: string): string =>
  EDITOR_CATALOGUE.find((item) => item.name === name)!.description;

describe('hoverAt', () => {
  it.each([
    ['@guards', 'guards', 'guards'],
    ['@guards', '@guards', 'guards'],
    ['@use', 'use', 'use'],
    ['@header', 'header', 'header'],
    ['@extend', 'extend', 'extend'],
    ['@extend', 'skills', 'skills'],
  ])('shows the text of the catalogue in %s at %s', (line, word, name) => {
    const found = hover(line, word, word.startsWith('@') ? 0 : 1);

    expect(found?.on).toBe(name);
    expect(found?.text).toContain(blockText(name));
    expect(found?.text).toContain('[Language reference](https://');
  });

  it('shows the type and the text of a field of a block and of an entry', () => {
    const guards = EDITOR_CATALOGUE.find(({ name }) => name === 'guards')!;

    expect(hover('  globs', 'globs')).toEqual({
      on: 'globs',
      text: `\`globs: string[]\`\n\n${guards.fields!['globs']!.description}`,
    });
    expect(hover('    paths', 'paths')?.text).toContain(guards.entryFields!['paths']!.description);
    expect(hover('  description', 'description', 11)?.on).toBe('description');
  });

  it('shows nothing behind an alias with the name of a block', () => {
    const text = `@use ./base as skills
@extend skills.review {
  description: "x"
}
@extend skills {
  a: 1
}
@extend skills.other {
  @use ./other
}
`;

    expect(hover('@extend skills.', 'skills', 1, text)).toBeNull();
    expect(hover('  description', 'description', 1, text)).toBeNull();
    expect(hover('@extend skills.', 'extend', 1, text)?.on).toBe('extend');
    expect(hover('  @use', 'use', 1, text)?.on).toBe('use');
    expect(hover('@extend skills {', 'skills', 1, text)?.on).toBe('skills');
  });

  it.each(['@use ./base as skills\n', '@guards {\n  @use ./base as globs\n}\n'])(
    'shows nothing for an alias with a known name in %j',
    (text) => {
      const alias = text.includes('globs') ? 'globs' : 'skills';

      expect(hover('@use', alias, 1, text)).toBeNull();
      expect(hover('@use', 'use', 1, text)?.on).toBe('use');
    }
  );

  const names = ['skills', 'agents.skills', 'team.lead', 'agents.team.lead'];

  it.each(names)('reads @extend %s as an agent', (target) => {
    const text = `@agents {
  skills: { description: "x" }
  "team.lead": { description: "x" }
}
@extend ${target} {
  tools: []
  hooks: { tools: [] }
  @use ./x
}
`;
    const agents = EDITOR_CATALOGUE.find(({ name }) => name === 'agents')!;

    expect(hover('  tools', 'tools', 1, text)?.text).toContain(
      agents.entryFields!['tools']!.description
    );
    expect(hover('  hooks', 'tools', 1, text)).toBeNull();
    expect(hover('@extend', target.split('.').at(-1)!, 1, text)).toBeNull();
    expect(hover('@extend', 'extend', 1, text)?.on).toBe('extend');
    expect(hover('  @use', 'use', 1, text)?.on).toBe('use');
  });

  it.each([
    ['dev', 'tools:'],
    ['dev', 'tools'],
    ['agents.dev', 'tools:'],
  ])('shows the text of an unfinished field in @extend %s at %s', (target, field) => {
    const text = `@agents { dev: {} }\n@extend ${target} {\n  ${field}\n}\n`;

    expect(hover('  tools', 'tools', 1, text)?.on).toBe('tools');
  });

  it('shows the text of a field name in quotes, and nothing for its value', () => {
    const text = '@guards {\n  "globs": ["globs"]\n  api: "globs"\n}\n';

    expect(hover('  "globs"', '"globs"', 0, text)).toEqual({
      ...hover('  globs', 'globs'),
      on: '"globs"',
    });
    expect(hover('["globs"]', '"globs"', 1, text)).toBeNull();
    expect(hover('  api', '"globs"', 1, text)).toBeNull();
  });

  it.each([
    ['the name of an entry', '  api', 'api'],
    ['a string', '  globs', '"globs"'],
    ['a name of Object', '    constructor', 'constructor'],
    ['the target of a skill', '@extend', 'review'],
    ['an own block', '@custom', 'custom'],
    ['a text', '  @guards', 'guards'],
    ['a path', '@use', 'base'],
    ['a bracket', '@custom', '{'],
  ])('shows nothing for %s', (_, line, word) => {
    expect(hover(line, word, word.startsWith('"') ? 3 : 1)).toBeNull();
  });
});

describe('the place which sets a value', () => {
  it('should come after the text about the field', () => {
    const text = '@agents {\n  a: { description: "d" content: "c" model: "x" }\n}\n';
    const document = TextDocument.create('file:///a.prs', 'promptscript', 1, text);
    const start = text.indexOf('model');
    const known = hoverAt(document, document.positionAt(start));

    const { contents } = withWhoSet(document, known, {
      start,
      end: start + 'model'.length,
      replaced: ['`base.prs:3`'],
    });

    expect((contents as MarkupContent).value).toBe(
      `${(known!.contents as MarkupContent).value}\n\n---\n\n**Set here.** It replaces \`base.prs:3\`.`
    );
  });
});
