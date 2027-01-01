// Not the editor subpath: TypeScript crashes on it when nx builds the library
import { getCompletions, type CompletionEntry } from '@promptscript/parser';
import {
  CompletionItemKind,
  InsertTextFormat,
  MarkupKind,
  type CompletionItem,
  type Position,
} from 'vscode-languageserver';
import type { TextDocument } from 'vscode-languageserver-textdocument';

const KINDS: Readonly<Record<CompletionEntry['kind'], CompletionItemKind>> = {
  directive: CompletionItemKind.Keyword,
  field: CompletionItemKind.Field,
  value: CompletionItemKind.EnumMember,
  block: CompletionItemKind.Module,
  entry: CompletionItemKind.Reference,
};

/**
 * What can be written at the position. It reads only the given document, so names of
 * other files are not offered.
 *
 * @param snippets - Whether the client can insert snippets
 */
export function completions(
  document: TextDocument,
  position: Position,
  snippets: boolean
): CompletionItem[] {
  const entries = getCompletions(document.getText(), document.offsetAt(position), { snippets });
  return entries.map((entry) => ({
    label: entry.label,
    kind: KINDS[entry.kind],
    documentation: { kind: MarkupKind.Markdown, value: entry.documentation },
    textEdit: {
      range: { start: document.positionAt(entry.start), end: document.positionAt(entry.end) },
      newText: entry.insertText,
    },
    ...(entry.isSnippet && { insertTextFormat: InsertTextFormat.Snippet }),
    ...(entry.detail !== undefined && { detail: entry.detail }),
    ...(entry.filterText !== undefined && { filterText: entry.filterText }),
    ...(entry.sortText !== undefined && { sortText: entry.sortText }),
  }));
}
