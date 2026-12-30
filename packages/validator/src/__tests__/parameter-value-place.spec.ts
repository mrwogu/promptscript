import { describe, expect, it } from 'vitest';
import { replacedText, TEXT_PARTS } from '@promptscript/core';
import type { SourceLocation, TextPart } from '@promptscript/core';
import { uncoveredMatches } from '../import-exclusions.js';
import { offsetLocation } from '../walker.js';

const at = (file: string, line: number): SourceLocation => ({ file, line, column: 1 });

/** `one {x} two` of a template file, filled with a value written in another file. */
function filled(template: string, argument: string): { text: string; loc: SourceLocation } {
  const written: TextPart = { text: 'one\n{x}\ntwo', loc: at(template, 2) };
  const part = replacedText(
    written,
    /\{(x)\}/g,
    () => 'value',
    () => at(argument, 7)
  );
  return { text: part.text, loc: { ...written.loc, [TEXT_PARTS]: [part] } };
}

describe('the place of a filled parameter', () => {
  it('names the place of the value, and the template around it', () => {
    const { text, loc } = filled('template.prs', 'project.prs');

    const places = ['one', 'value', 'lue', 'two'].map((word) => {
      const { file, line } = offsetLocation(loc, text, text.indexOf(word));
      return `${file}:${line}`;
    });

    expect(places).toEqual(['template.prs:2', 'project.prs:7', 'project.prs:7', 'template.prs:4']);
  });

  it('follows the parts of a value which was filled itself', () => {
    const argument: TextPart = { text: '{q} end', loc: at('argument.prs', 3) };
    const value = replacedText(
      argument,
      /\{(q)\}/g,
      () => 'start',
      () => at('project.prs', 9)
    );
    const written: TextPart = { text: '{x}', loc: at('template.prs', 2) };
    const part = replacedText(
      written,
      /\{(x)\}/g,
      () => value.text,
      () => value
    );
    const loc = { ...written.loc, [TEXT_PARTS]: [part] };

    const places = ['start', 'end'].map((word) => {
      const { file, line } = offsetLocation(loc, part.text, part.text.indexOf(word));
      return `${file}:${line}`;
    });

    expect(places).toEqual(['project.prs:9', 'argument.prs:3']);
  });

  it.each<[string, string, string, (number | undefined)[]]>([
    ['the value', 'imported', 'own', [undefined, 4, undefined]],
    ['the template', 'own', 'imported', [0, undefined, 10]],
  ])('checks the file of %s on its own', (_name, template, argument, expected) => {
    const { text, loc } = filled(template, argument);

    const filter = uncoveredMatches(text, loc, (place) => place.file === 'imported')!;

    const reported = ['one', 'value', 'two'].map((word) =>
      filter(text.indexOf(word), text.indexOf(word) + word.length)
    );
    expect(reported).toEqual(expected);
  });
});
