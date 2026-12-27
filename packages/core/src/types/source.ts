/**
 * Key of the parts of a joined text. It is a symbol, so that no output which
 * prints a position can print the parts, while copies of a position keep them.
 */
export const TEXT_PARTS: unique symbol = Symbol.for('promptscript.textParts');

/**
 * Key of the other places of a value which several files write. It is a symbol for the same
 * reason as `TEXT_PARTS`.
 */
export const OTHER_PLACES: unique symbol = Symbol.for('promptscript.otherPlaces');

/**
 * Represents a location in source code.
 */
export interface SourceLocation {
  /** File path */
  file: string;
  /** Line number (1-indexed) */
  line: number;
  /** Column number (1-indexed) */
  column: number;
  /** Byte offset from start of file */
  offset?: number;
  /** The texts a joined text was made of, so that each keeps its own position. */
  [TEXT_PARTS]?: readonly TextPart[];
  /** Where the same value is written too, for example an equal item of two joined lists. */
  [OTHER_PLACES]?: readonly SourceLocation[];
}

/**
 * One source of a joined text.
 */
export interface TextPart {
  readonly text: string;
  readonly loc: SourceLocation;
  /** Set when the lines of the text are not lines of the file. */
  readonly reshaped?: boolean;
  /** Set when `text` was made by replacing ranges of another part. */
  readonly from?: { readonly part: TextPart; readonly edits: readonly TextEdit[] };
  /** The ranges of the text which repeat a value held elsewhere. */
  readonly copies?: readonly TextCopy[];
}

/**
 * `length` characters at `at` of a text which repeat the value held at `loc`.
 */
export interface TextCopy {
  readonly at: number;
  readonly length: number;
  readonly loc: SourceLocation;
}

/**
 * A replaced range: `length` characters at `at` of the new text stand for
 * `sourceLength` characters of the source text.
 */
export interface TextEdit {
  readonly at: number;
  readonly length: number;
  readonly sourceLength: number;
  /** Where the new text is written, when that is not where the replaced range is. */
  readonly loc?: SourceLocation;
  /**
   * The new text as a part of its own, when it was itself made of other parts. A position in it
   * is traced through that part, in place of `loc`.
   */
  readonly value?: TextPart;
}

/**
 * Range in source code (start to end).
 */
export interface SourceRange {
  start: SourceLocation;
  end: SourceLocation;
}
