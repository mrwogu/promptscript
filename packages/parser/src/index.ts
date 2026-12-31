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
  parseFile,
  parseFileOrThrow,
  parseCanonical,
  parseCanonicalOrThrow,
  parseCanonicalFile,
  parseCanonicalFileOrThrow,
  parseFileCanonical,
  parseFileCanonicalOrThrow,
  maskLongFences,
  readTokens,
} from './parse.js';
export type { CanonicalParseResult, ParseOptions, ParseResult } from './parse.js';

export {
  getCompletionContext,
  hasFieldSeparator,
  type CompletionContext,
} from './completion-context.js';
export type { Comment } from './comments.js';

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
