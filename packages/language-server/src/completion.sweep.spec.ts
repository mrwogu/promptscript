import { InsertTextFormat, type CompletionItem, type TextEdit } from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { parse, tokenize } from '@promptscript/parser';
import { describe, expect, it } from 'vitest';
import { completions } from './completion.js';

/** Small valid files, so that each place of each can be asked in a short time. */
const SOURCES: Readonly<Record<string, string>> = {
  head: '@meta { id: "a" syntax: "1.6.0" }\n\n@inherit ./base\n@use ./a as b\n@use @org/c\n',
  lines: '@meta\n{\n  id\n  : "a"\n}\n@inherit\n@org/parent\n@use\r\n  # why\r\n  ./base\r\n',
  entries:
    '@skills {\n  review: { description: "d" sealed: true }\n}\n@extend skills.review {\n  content: "c"\n}\n',
  values:
    '@meta { risk: "low" tags: ["x", "y"] }\n@hooks { a: { enabled: false event: "stop" } }\n',
  inner:
    '@standards {\n  @use ./x as y\n  @header "T"\n  git: { a: "b" }\n}\n@extend\n  standards\n{}\n',
};

const SEPARATORS: ReadonlySet<string> = new Set([':', '?', '!', '=']);
/** Tokens which end a place, or begin the next directive. */
const ENDS: ReadonlySet<string> = new Set(['}', ']', ',', '@']);

const imagesOf = (text: string): string[] => tokenize(text).tokens.map(({ image }) => image);
const isSeparator = (image: string | undefined): boolean => SEPARATORS.has(image ?? '');

/** The names of the fields in the braces around the offset, without the word at it. */
function written(source: string, start: number, end: number): string[] {
  const open: number[] = [];
  for (let at = 0; at < start; at++) {
    if (source[at] === '{') open.push(at);
    if (source[at] === '}') open.pop();
  }
  const from = open.at(-1);
  if (from === undefined) return [];
  let depth = 0;
  let own = '';
  for (let at = from + 1; at < source.length && depth >= 0; at++) {
    if (source[at] === '{') depth++;
    if (source[at] === '}') depth--;
    if (depth === 0 && (at < start || at >= end)) own += source[at];
  }
  const images = imagesOf(own);
  return images.filter((_, index) => isSeparator(images[index + 1]));
}

/** What the inserted text doubles with the text behind it, if anything. */
function doubled(item: CompletionItem, inserted: string, behind: string): string | undefined {
  const [first, second] = imagesOf(behind);
  if (first === undefined) return undefined;
  const isDirective = inserted.startsWith('@');
  if (isSeparator(first)) {
    if (inserted.endsWith(':')) return 'doubles the separator';
    return isDirective ? 'makes a field of a directive' : undefined;
  }
  if (ENDS.has(first) || isSeparator(second)) return undefined;
  if (item.insertTextFormat === InsertTextFormat.Snippet) return 'writes a second argument';
  const isName = !inserted.endsWith(':') && !isDirective;
  return isName && /^["\w]/.test(first) ? 'writes a second name or value' : undefined;
}

/** What the edit of the item damages or doubles, if anything. */
function problemOf(document: TextDocument, item: CompletionItem): string | undefined {
  const source = document.getText();
  const { range, newText } = item.textEdit as TextEdit;
  const start = document.offsetAt(range.start);
  const end = document.offsetAt(range.end);
  const before = source.slice(0, start);
  if (!/^@?[\w.-]*$/.test(source.slice(start, end))) return 'replaces more than a word';
  if (newText.endsWith(': ') && written(source, start, end).includes(item.label)) {
    return 'writes a field twice';
  }
  if (before.endsWith('@') || newText.startsWith('@@')) return 'doubles the @';
  if (newText.startsWith('@') && /\sas$/.test(before.trimEnd())) return 'overwrites an alias';
  return doubled(item, newText.trim(), source.slice(end));
}

describe('completions at each place of a valid file', () => {
  it.each(Object.entries(SOURCES))('damage nothing in %s', (_, source) => {
    expect(parse(source).errors).toEqual([]);
    const document = TextDocument.create('file:///a.prs', 'promptscript', 1, source);
    const problems = new Set<string>();
    for (let offset = 0; offset <= source.length; offset++) {
      const position = document.positionAt(offset);
      // Between CR and LF there is no position of its own
      if (document.offsetAt(position) !== offset) continue;
      for (const snippets of [true, false]) {
        for (const item of completions(document, position, snippets)) {
          const problem = problemOf(document, item);
          if (problem) {
            const marked = `${source.slice(0, offset)}|${source.slice(offset)}`;
            problems.add(`${problem}: ${item.label} at ${JSON.stringify(marked)}`);
          }
        }
      }
    }

    expect([...problems].slice(0, 12)).toEqual([]);
  });
});
