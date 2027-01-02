import { Blob } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as monaco from 'monaco-editor/editor/editor.api.js';
import { createHighlighter } from 'shiki';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PRS_LANGUAGE_ID, registerPrsLanguage } from '../utils/prs-language';

const F3 = '```';
const F4 = '````';
const F5 = '`````';
const CODE = 'code {{x}}';
const TEXT = 'text {{x}}';

/** Lines of a prompt. A slot has its colour in text, but not in code. */
const FORMS: Array<[string, string[]]> = [
  ['a fence', [`${F3}ts`, CODE, F3, TEXT]],
  ['a fence without a name', [F3, CODE, F3, TEXT]],
  ['more words after the name', [`${F3}ts title="a"`, CODE, F3, TEXT]],
  ['a longer closing fence', [`${F3}python`, CODE, F5, TEXT]],
  ['a fence inside of a longer one', [`${F4}text`, `${F3}ts`, CODE, F3, CODE, F4, TEXT]],
  ['a fence inside of one without a name', [F4, F3, CODE, F3, CODE, F4, TEXT]],
  ['a fence inside of markdown', [`${F4}markdown`, `${F3}ts`, CODE, F3, CODE, F4, TEXT]],
  ['an open fence inside of markdown', [`${F4}md`, `${F3}sh`, CODE, F4, TEXT]],
  ['three levels', [`${F5}md`, `${F4}md`, `${F3}ts`, CODE, F3, F4, CODE, F5, TEXT]],
  ['backticks in a line of code', [`${F3}ts`, `a ${F3}`, `${F3} x`, CODE, F3, TEXT]],
  ['a string left open in the code', [`${F3}ts`, 'a = `b', CODE, F3, TEXT]],
  ['code in one line', [`${F3}a${F3}`, TEXT, `${F3}ts`, CODE, F3, TEXT]],
  ['two fences', [`${F3}ts`, CODE, F3, TEXT, F4, CODE, F4, TEXT]],
  ['an open fence', [`${F3}ts`, CODE]],
  ['an open longer fence', [`${F4}md`, CODE, F3, CODE]],
];

type SlotLines = (source: string) => boolean[];

function monacoSlots(source: string): boolean[] {
  return monaco.editor
    .tokenize(source, PRS_LANGUAGE_ID)
    .map((line) => line.some((token) => token.type.startsWith('variable.name')));
}

async function textMateSlots(): Promise<SlotLines> {
  const path = resolve(__dirname, '../../../../apps/vscode/syntaxes/promptscript.tmLanguage.json');
  const grammar = JSON.parse(readFileSync(path, 'utf-8')) as object;
  const highlighter = await createHighlighter({
    langs: [
      { ...grammar, name: PRS_LANGUAGE_ID } as never,
      'typescript',
      'python',
      'shellscript',
      'markdown',
    ],
    themes: ['github-dark'],
  });
  return (source) =>
    highlighter
      .codeToTokens(source, {
        lang: PRS_LANGUAGE_ID as never,
        theme: 'github-dark',
        includeExplanation: true,
      })
      .tokens.map((line) =>
        line
          .flatMap((token) => token.explanation ?? [])
          .some((part) => part.scopes.some((s) => s.scopeName === 'variable.other.template.prs'))
      );
}

describe('forms of a code fence in a prompt', () => {
  const highlighters: Record<string, SlotLines> = {};

  beforeAll(async () => {
    // Shiki reads its engine as a stream, which the Blob of jsdom does not have
    vi.stubGlobal('Blob', Blob);
    registerPrsLanguage(monaco as never);
    highlighters['Monaco'] = monacoSlots;
    highlighters['TextMate'] = await textMateSlots();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  describe.each(['"""', '""""'])('in a %s text', (quotes) => {
    describe.each(['Monaco', 'TextMate'])('in %s', (name) => {
      it.each(FORMS)('reads %s', (_form, lines) => {
        const text = lines.map((line) => `    ${line}`);
        const source = ['@identity {', `  ${quotes}`, ...text, `  ${quotes}`, '}', `a: "{{x}}"`];

        const slots = highlighters[name]!(source.join('\n'));

        expect(slots.slice(2, -3)).toEqual(lines.map((line) => line === TEXT));
        expect(slots.at(-1)).toBe(true);
      });
    });
  });

  it.each(['Monaco', 'TextMate'])('ends the text at quotes in the opening line in %s', (name) => {
    const source = `@identity { """${F3}ts """ }\n@context { a: "{{x}}" }`;

    expect(highlighters[name]!(source)).toEqual([false, true]);
  });
});
