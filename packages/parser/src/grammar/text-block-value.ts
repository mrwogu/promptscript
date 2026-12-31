import type { IToken } from 'chevrotain';
import { dedentLines, type TextEdit } from '@promptscript/core';
import { longFenceLength } from '../lexer/text-block.js';

export interface TextBlockValue {
  value: string;
  /** Where the value starts in the text between the quotes. */
  offset: number;
  /** Set when white space of the first line is not written as in the source. */
  moved?: MovedLine;
}

interface MovedLine {
  /** The value with its first line as in the source, from `offset`. */
  source: string;
  edits: TextEdit[];
}

const indentOf = (line: string): string => /^[ \t]*/.exec(line)![0];

/** The white space which differs between a line of the source and of the value. */
function changedSpace(source: string, line: string): TextEdit[] {
  const runs = (text: string): string[] => [
    indentOf(text),
    ...text.slice(indentOf(text).length).split(/([ \t]+)/),
  ];
  const written = runs(source);
  const edits: TextEdit[] = [];
  let at = 0;
  runs(line).forEach((run, index) => {
    const sourceLength = written[index]!.length;
    if (sourceLength !== run.length) edits.push({ at, length: run.length, sourceLength });
    at += run.length;
  });
  return edits;
}

/**
 * Read the text between the quotes of a text block. The indent that all lines share is the
 * layout of the source file, so it goes. The rest of the indent is part of the text, also on the
 * first line, where it can make an indented code block or the level of a list item. Text behind
 * the opening quotes has no indent of its own, so only the lines below it are measured then.
 */
export function readTextBlockValue(body: string): TextBlockValue {
  const [first = '', ...rest] = body.split('\n');
  const lines = [first, ...dedentLines(rest)];
  const top = lines.findIndex((line) => line.trim() !== '');
  const text = lines.slice(Math.max(top, 0)).join('\n').trimEnd();
  const textStart = body.length - body.trimStart().length;
  const lineStart = body.lastIndexOf('\n', textStart - 1) + 1;
  // Such as a byte order mark, which is not an indent
  const hasOtherSpace = /[^ \t]/.test(body.slice(lineStart, textStart));
  if (top <= 0 || hasOtherSpace) return { value: text.trim(), offset: textStart };

  const line = text.split('\n', 1)[0]!;
  const written = body.slice(lineStart).split('\n', 1)[0]!;
  // The end of the last line is not in the value
  const source = line === text ? written.trimEnd() : written;
  if (source.endsWith(line)) {
    return { value: text, offset: textStart - indentOf(line).length };
  }
  return {
    value: text,
    offset: lineStart,
    moved: { source: source + text.slice(line.length), edits: changedSpace(source, line) },
  };
}

/** Offset of the first character of the text in a token, or of the quotes when it is empty. */
export function textBlockStart({ image, startOffset }: IToken): number {
  const quotes = longFenceLength(image) ?? 3;
  const body = image.slice(quotes, -quotes);
  return body.trim() === '' ? startOffset : startOffset + quotes + readTextBlockValue(body).offset;
}
