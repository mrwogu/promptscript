/**
 * Chevrotain-based parser for the PromptScript language.
 *
 * Handles the lexical analysis and parsing of `.prs` files into the Abstract Syntax Tree (AST).
 *
 * @packageDocumentation
 */

// Main parse functions
export {
  parse,
  parseOrThrow,
  parseCanonical,
  parseCanonicalOrThrow,
  maskLongFences,
  readTokens,
} from './parse.js';
export {
  parseFile,
  parseFileOrThrow,
  parseCanonicalFile,
  parseCanonicalFileOrThrow,
  parseFileCanonical,
  parseFileCanonicalOrThrow,
} from './parse-file.js';
export type { CanonicalParseResult, ParseOptions, ParseResult } from './parse.js';

export {
  getCompletionContext,
  hasFieldSeparator,
  type CompletionContext,
} from './completion-context.js';
export { describe, fieldsOf, getCompletions, type CompletionEntry } from './completion.js';
export type { Comment } from './comments.js';

// Editor support, without file access also as '@promptscript/parser/editor'
export { EDITOR_TOKEN_TYPES, parseForEditor } from './editor.js';
export type {
  EditorError,
  EditorParseResult,
  EditorToken,
  EditorTokenType,
  NodeRanges,
  OffsetRange,
} from './editor.js';

// Printer
export { printProgram } from './printer.js';
export { programKey } from './program-key.js';
export { formatSource, type FormatResult } from './format.js';

// Lexer components
export { PSLexer, tokenize } from './lexer/index.js';
export * from './lexer/tokens.js';

// Parser components
export { PromptScriptParser, createParser, parser } from './grammar/parser.js';
export {
  createVisitor,
  visitor,
  type EnvProvider,
  type VisitorDiagnostic,
} from './grammar/visitor.js';
