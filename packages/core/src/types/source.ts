/**
 * Key of the parts of a joined text. It is a symbol, so that no output which
 * prints a position can print the parts, while copies of a position keep them.
 */
export const TEXT_PARTS: unique symbol = Symbol.for('promptscript.textParts');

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
}

/**
 * One source of a joined text.
 */
export interface TextPart {
  readonly text: string;
  readonly loc: SourceLocation;
  /** Set when parameters changed the number of lines of the text. */
  readonly reshaped?: boolean;
}

/**
 * Range in source code (start to end).
 */
export interface SourceRange {
  start: SourceLocation;
  end: SourceLocation;
}
