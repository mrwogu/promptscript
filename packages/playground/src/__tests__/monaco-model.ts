import { createPrsCompletionProvider } from '../utils/prs-language';

export interface Suggestion {
  label: string;
  insertText: string;
  insertTextRules?: number;
  kind: number;
  detail?: string;
  filterText?: string;
  documentation: { value: string };
  range: {
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
  };
}

export const monaco = {
  languages: {
    CompletionItemKind: { Keyword: 14, Field: 3, EnumMember: 16, Module: 8, Reference: 17 },
    CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
  },
};

/** The part of a Monaco text model which the completion asks for. */
export function modelOf(text: string): {
  getValue: () => string;
  getOffsetAt: (position: { lineNumber: number; column: number }) => number;
  getPositionAt: (offset: number) => { lineNumber: number; column: number };
} {
  const starts = [0, ...[...text.matchAll(/\n/g)].map(({ index }) => index + 1)];
  return {
    getValue: () => text,
    getOffsetAt: ({ lineNumber, column }) => starts[lineNumber - 1]! + column - 1,
    getPositionAt: (offset) => {
      const lineNumber = starts.filter((start) => start <= offset).length;
      return { lineNumber, column: offset - starts[lineNumber - 1]! + 1 };
    },
  };
}

/** The suggestions of the playground with the cursor at the offset. */
export function suggestAt(text: string, offset: number): Suggestion[] {
  const model = modelOf(text);
  const result = createPrsCompletionProvider(monaco as never).provideCompletionItems(
    model as never,
    model.getPositionAt(offset) as never,
    {} as never,
    {} as never
  ) as { suggestions: Suggestion[] };
  return result.suggestions;
}
