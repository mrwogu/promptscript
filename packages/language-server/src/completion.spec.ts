import { getCompletions } from '@promptscript/parser/editor';
import {
  CompletionItemKind,
  InsertTextFormat,
  MarkupKind,
  type TextEdit,
} from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { describe, expect, it } from 'vitest';
import { completions } from './completion.js';

const SOURCE =
  '@meta {\r\n  id: "a"\r\n  sy\r\n}\r\n@skills {\r\n  a: {}\r\n}\r\n@extend skills.a {}\r\n@';

const document = TextDocument.create('file:///a.prs', 'promptscript', 1, SOURCE);

describe('completions for the language client', () => {
  it('replaces the same text as the shared function at each position', () => {
    for (let offset = 0; offset <= SOURCE.length; offset++) {
      const position = document.positionAt(offset);
      // Between CR and LF there is no position of its own
      if (document.offsetAt(position) !== offset) continue;
      const expected = getCompletions(SOURCE, offset, { snippets: true });
      const items = completions(document, position, true);

      expect(
        items.map(({ label, textEdit }) => {
          const { range, newText } = textEdit as TextEdit;
          return [label, newText, document.offsetAt(range.start), document.offsetAt(range.end)];
        })
      ).toEqual(expected.map((e) => [e.label, e.insertText, e.start, e.end]));
    }
  });

  it('turns an entry into an item of the protocol', () => {
    const [meta] = completions(document, document.positionAt(SOURCE.length), true);

    expect(meta).toMatchObject({
      label: '@meta',
      kind: CompletionItemKind.Keyword,
      insertTextFormat: InsertTextFormat.Snippet,
      documentation: { kind: MarkupKind.Markdown },
    });
  });

  it('keeps the order and the type of a field', () => {
    const items = completions(document, { line: 2, character: 4 }, true);

    expect(items[0]).toMatchObject({
      label: 'syntax',
      kind: CompletionItemKind.Field,
      detail: 'string',
      sortText: '0syntax',
    });
    expect(items.at(-1)?.sortText).toBe('1@header');
  });
});
