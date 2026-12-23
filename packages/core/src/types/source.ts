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
  parts?: readonly TextPart[];
}

/**
 * One source of a joined text.
 */
export interface TextPart {
  readonly text: string;
  readonly loc: SourceLocation;
}

/**
 * Range in source code (start to end).
 */
export interface SourceRange {
  start: SourceLocation;
  end: SourceLocation;
}
