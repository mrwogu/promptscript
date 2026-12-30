import { readFileSync } from 'node:fs';
import type { ILexingError, IToken, Lexer } from 'chevrotain';
import { PSLexer, TripleQuoteLexer, lex, tokenize } from './lexer/lexer.js';
import { findQuoteHint, longFenceLength } from './lexer/text-block.js';
import { LBrace, Meta, RBrace, TextBlock } from './lexer/tokens.js';
import { collectComments, type Comment } from './comments.js';
import { acquireParser, releaseParser } from './grammar/parser-pool.js';
import { createVisitor, type EnvProvider } from './grammar/visitor.js';
import { describeParseErrors, visible } from './grammar/error-messages.js';
import type { CanonicalProgram, Program } from '@promptscript/core';
import {
  ParseError,
  SYNTAX_FEATURES,
  compareVersions,
  getMinimumVersionForFeature,
  isValidVersion,
  toLegacyProgram,
} from '@promptscript/core';

/**
 * Options for parsing PromptScript source code.
 */
export interface ParseOptions {
  /** Filename for error reporting. Defaults to '<unknown>'. */
  filename?: string;
  /**
   * Continue parsing even when errors are encountered. Defaults to false.
   * Alias: `recovery`
   */
  tolerant?: boolean;
  /**
   * Enable recovery mode for partial parsing. Alias for `tolerant`.
   * When true, the parser will attempt to continue after errors.
   */
  recovery?: boolean;
  /**
   * Enable environment variable interpolation. Defaults to false.
   * When true, ${VAR} and ${VAR:-default} syntax will be replaced with
   * actual environment variable values.
   */
  interpolateEnv?: boolean;
  /**
   * Custom environment provider function for variable interpolation.
   * When provided, this function is used to look up environment variable values
   * instead of the default process.env lookup.
   * Only used when interpolateEnv is true.
   */
  envProvider?: EnvProvider;
}

/**
 * Result of parsing PromptScript source code.
 */
export interface ParseResult {
  /** The parsed AST, or null if parsing failed with tolerant=false. */
  ast: Program | null;
  /** List of errors encountered during parsing. */
  errors: ParseError[];
  /** Comments in source order. They are not part of the AST. */
  comments: readonly Comment[];
}

/**
 * Result of parsing PromptScript into the immutable canonical AST.
 */
export interface CanonicalParseResult {
  /** The canonical AST, or null if parsing failed with tolerant=false. */
  ast: CanonicalProgram | null;
  /** List of errors encountered during parsing. */
  errors: ParseError[];
  /** Comments in source order. They are not part of the AST. */
  comments: readonly Comment[];
}

/**
 * Parse PromptScript source code into the immutable canonical AST.
 *
 * @param source - The PromptScript source code to parse
 * @param options - Parsing options
 * @returns CanonicalParseResult with AST and any errors
 *
 * @example
 * ```typescript
 * const result = parseCanonical(`
 *   @meta {
 *     id: "my-project"
 *     syntax: "1.0.0"
 *   }
 *
 *   @identity {
 *     """
 *     You are a helpful assistant.
 *     """
 *   }
 * `, { filename: 'project.prs' });
 *
 * if (result.errors.length === 0) {
 *   console.log(result.ast);
 * }
 * ```
 */
export function parseCanonical(source: string, options: ParseOptions = {}): CanonicalParseResult {
  return readSource(source, options).result;
}

/** Without such a line there is no long fence, so there is nothing to read another way. */
const MAY_HOLD_FENCE = /"{4}[ \t]*\r?\n/;

/**
 * Pick how to read the source and parse it. The pick is made without
 * interpolation, so the env provider only sees the reading that is returned.
 */
function readSource(
  source: string,
  options: ParseOptions
): { result: CanonicalParseResult; tripleQuotesOnly: boolean } {
  if (!options.interpolateEnv || !MAY_HOLD_FENCE.test(source)) {
    return pickReading(source, options);
  }
  const { tripleQuotesOnly } = pickReading(source, { ...options, interpolateEnv: false });
  const lexer = tripleQuotesOnly ? TripleQuoteLexer : PSLexer;
  const result = parseSource(source, options, lexer);
  return { result: withQuoteHint(result, source, options.filename), tripleQuotesOnly };
}

/**
 * Parse with long fences. A source that is also valid with only `"""` blocks was
 * written before long fences and keeps that meaning, unless it declares a syntax
 * version that has them.
 */
function pickReading(
  source: string,
  options: ParseOptions
): { result: CanonicalParseResult; tripleQuotesOnly: boolean } {
  const result = parseSource(source, options, PSLexer);
  const failed = result.errors.length > 0;
  // The declared version is taken from the long fence reading, the one it would select.
  if (
    MAY_HOLD_FENCE.test(source) &&
    !declaresLongFences(failed ? parseMetaOnly(source) : result.ast)
  ) {
    const older = parseSource(source, options, TripleQuoteLexer);
    if (older.errors.length === 0) return { result: older, tripleQuotesOnly: true };
  }
  return {
    result: withQuoteHint(result, source, options.filename),
    tripleQuotesOnly: false,
  };
}

/**
 * The `@meta` block on its own, so that it can be read when the rest of the
 * source does not parse. It is always the first declaration.
 */
function parseMetaOnly(source: string): CanonicalProgram | null {
  const { tokens } = tokenize(source);
  if (tokens[1]?.tokenType !== Meta) return null;
  let depth = 0;
  for (const token of tokens) {
    if (token.tokenType === LBrace) depth++;
    else if (token.tokenType === RBrace && --depth === 0) {
      return parseSource(source.slice(0, token.endOffset! + 1), {}, PSLexer).ast;
    }
  }
  return null;
}

function declaresLongFences(program: CanonicalProgram | null): boolean {
  const version = program?.meta?.fields['syntax'];
  const minimum = getMinimumVersionForFeature(SYNTAX_FEATURES.LONG_TEXT_FENCE)!;
  return (
    typeof version === 'string' && isValidVersion(version) && compareVersions(version, minimum) >= 0
  );
}

/** Quote mistakes surface as errors far from the cause, so name the cause too. */
function withQuoteHint(
  result: CanonicalParseResult,
  source: string,
  filename = '<unknown>'
): CanonicalParseResult {
  if (result.errors.length === 0) return result;
  const hint = findQuoteHint(source, tokenize(source).tokens);
  if (!hint) return result;
  const error = new ParseError(hint.message, {
    file: filename,
    line: hint.token.startLine!,
    column: hint.token.startColumn!,
  });
  return {
    ...result,
    errors: hint.certain ? [error, ...result.errors] : [...result.errors, error],
  };
}

/**
 * The tokens of a source in the reading that {@link parse} picks for it, for
 * tools that need the places of its declarations.
 *
 * @internal
 */
export function readTokens(source: string): IToken[] {
  const older = MAY_HOLD_FENCE.test(source) && readSource(source, {}).tripleQuotesOnly;
  return lex(older ? TripleQuoteLexer : PSLexer, source).tokens;
}

/**
 * Blank out every long fence text block, keeping offsets and line breaks, so a
 * scanner that only knows `"""` can read the source.
 *
 * @param source - Source code to mask
 * @returns Source of the same length in which each long fence is a `"""` block
 */
export function maskLongFences(source: string): string {
  const fences = tokenize(source).tokens.filter(
    (token) => token.tokenType === TextBlock && longFenceLength(token.image) !== undefined
  );
  if (fences.length === 0 || readSource(source, {}).tripleQuotesOnly) return source;
  let masked = '';
  let copied = 0;
  for (const token of fences) {
    const blank = token.image.slice(3, -3).replaceAll(/[^\r\n]/g, ' ');
    masked += `${source.slice(copied, token.startOffset)}"""${blank}"""`;
    copied = token.startOffset + token.image.length;
  }
  return masked + source.slice(copied);
}

/** What is wrong at the character which the lexer cannot read. */
function describeLexError(source: string, offset: number): string {
  const character = source[offset]!;
  if (character === '"') {
    return source.slice(offset - 2, offset) === '""'
      ? 'Missing closing """ for the text block which starts here.'
      : 'This string is not closed.';
  }
  const message = `Unexpected character "${visible(character)}".`;
  // Detect ".word/" pattern — user likely meant "./" relative path prefix
  if (character === '/' && /\.\w+$/.test(source.slice(Math.max(0, offset - 60), offset))) {
    return `${message} Hint: relative paths must start with "./" or "../" (e.g., "./path/to/file")`;
  }
  return message;
}

function toLexError(err: ILexingError, source: string, filename: string): ParseError {
  // Chevrotain lexer errors always have line/column when source has content
  return new ParseError(describeLexError(source, err.offset), {
    file: filename,
    line: err.line!,
    column: err.column!,
  });
}

function parseSource(source: string, options: ParseOptions, lexer: Lexer): CanonicalParseResult {
  const {
    filename = '<unknown>',
    tolerant = false,
    recovery = false,
    interpolateEnv = false,
    envProvider,
  } = options;
  const isRecoveryMode = tolerant || recovery;
  // Lexing phase
  const lexResult = lex(lexer, source);
  const errors = lexResult.errors.map((err) => toLexError(err, source, filename));
  const comments = collectComments(lexResult, filename, source);

  if (errors.length > 0 && !isRecoveryMode) {
    return { ast: null, errors, comments };
  }

  // Parsing phase
  const requestParser = acquireParser();
  let cst;
  try {
    requestParser.input = lexResult.tokens;
    requestParser.source = source;
    cst = requestParser.program();

    // Errors must be drained before release because releasing resets the instance
    const parseAgain = (tokens: IToken[]): typeof requestParser.errors => {
      requestParser.input = tokens;
      requestParser.program();
      return requestParser.errors;
    };
    for (const { message, line, column } of describeParseErrors(
      requestParser.errors,
      lexResult.tokens,
      parseAgain,
      source
    )) {
      errors.push(new ParseError(message, { file: filename, line, column }));
    }
  } finally {
    releaseParser(requestParser);
  }

  if (errors.length > 0 && !isRecoveryMode) {
    return { ast: null, errors, comments };
  }

  // AST transformation phase
  try {
    // Configure visitor with interpolation setting
    const requestVisitor = createVisitor();
    requestVisitor.setInterpolateEnv(interpolateEnv);
    if (envProvider) {
      requestVisitor.setEnvProvider(envProvider);
    } else {
      requestVisitor.resetEnvProvider();
    }
    const ast = requestVisitor.visit(cst, filename) as CanonicalProgram;
    for (const diagnostic of requestVisitor.takeDiagnostics()) {
      errors.push(new ParseError(diagnostic.message, diagnostic.loc));
    }
    if (errors.length > 0 && !isRecoveryMode) {
      return { ast: null, errors, comments };
    }
    return { ast, errors, comments };
  } catch (err) {
    errors.push(
      new ParseError(`AST transformation: ${err instanceof Error ? err.message : String(err)}`, {
        file: filename,
        line: 1,
        column: 1,
      })
    );
    return { ast: null, errors, comments };
  }
}

/**
 * Parse PromptScript source code into the mutable legacy AST.
 *
 * The returned graph is detached from the canonical parser output so existing
 * consumers may continue to mutate it during the compatibility window.
 */
export function parse(source: string, options: ParseOptions = {}): ParseResult {
  const result = parseCanonical(source, options);
  return {
    ast: result.ast ? toLegacyProgram(result.ast, { preserveCanonicalBody: true }) : null,
    errors: result.errors,
    comments: result.comments,
  };
}

/**
 * Parse PromptScript source code into the canonical AST, throwing on error.
 */
export function parseCanonicalOrThrow(source: string, options?: ParseOptions): CanonicalProgram {
  const result = parseCanonical(source, options);
  if (!result.ast || result.errors.length > 0) {
    throw result.errors[0]!;
  }
  return result.ast;
}

/**
 * Parse PromptScript source code into an AST, throwing on error.
 *
 * @param source - The PromptScript source code to parse
 * @param options - Parsing options
 * @returns The parsed Program AST
 * @throws {ParseError} If parsing fails
 *
 * @example
 * ```typescript
 * try {
 *   const ast = parseOrThrow(source, { filename: 'project.prs' });
 *   console.log(ast.meta?.fields.id);
 * } catch (error) {
 *   console.error('Parse failed:', error);
 * }
 * ```
 */
export function parseOrThrow(source: string, options?: ParseOptions): Program {
  const result = parse(source, options);

  if (!result.ast || result.errors.length > 0) {
    // If ast is null, parse() always populates errors array, so firstError is guaranteed
    const firstError = result.errors[0]!;
    throw firstError;
  }

  return result.ast;
}

/**
 * Parse a PromptScript file from disk.
 *
 * @param filePath - Path to the .prs file
 * @param options - Parsing options (filename defaults to filePath)
 * @returns ParseResult with AST and any errors
 *
 * @example
 * ```typescript
 * const result = parseFile('./project.prs');
 *
 * if (result.errors.length === 0) {
 *   console.log(result.ast);
 * }
 * ```
 */
export function parseFile(
  filePath: string,
  options: Omit<ParseOptions, 'filename'> = {}
): ParseResult {
  try {
    const source = readFileSync(filePath, 'utf-8');
    return parse(source, { ...options, filename: filePath });
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    return {
      ast: null,
      errors: [
        new ParseError(`Failed to read file: ${error.message}`, {
          file: filePath,
          line: 1,
          column: 1,
        }),
      ],
      comments: [],
    };
  }
}

/**
 * Parse a PromptScript file from disk into the canonical AST.
 */
export function parseCanonicalFile(
  filePath: string,
  options: Omit<ParseOptions, 'filename'> = {}
): CanonicalParseResult {
  try {
    const source = readFileSync(filePath, 'utf-8');
    return parseCanonical(source, { ...options, filename: filePath });
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    return {
      ast: null,
      errors: [
        new ParseError(`Failed to read file: ${error.message}`, {
          file: filePath,
          line: 1,
          column: 1,
        }),
      ],
      comments: [],
    };
  }
}

/**
 * Compatibility alias for parseCanonicalFile.
 */
export function parseFileCanonical(
  filePath: string,
  options: Omit<ParseOptions, 'filename'> = {}
): CanonicalParseResult {
  return parseCanonicalFile(filePath, options);
}

/**
 * Parse a PromptScript file from disk, throwing on error.
 *
 * @param filePath - Path to the .prs file
 * @param options - Parsing options
 * @returns The parsed Program AST
 * @throws {ParseError} If reading or parsing fails
 *
 * @example
 * ```typescript
 * try {
 *   const ast = parseFileOrThrow('./project.prs');
 *   console.log(ast.meta?.fields.id);
 * } catch (error) {
 *   console.error('Failed:', error);
 * }
 * ```
 */
export function parseFileOrThrow(
  filePath: string,
  options: Omit<ParseOptions, 'filename'> = {}
): Program {
  const result = parseFile(filePath, options);

  if (!result.ast || result.errors.length > 0) {
    // If ast is null, parseFile() always populates errors array, so firstError is guaranteed
    const firstError = result.errors[0]!;
    throw firstError;
  }

  return result.ast;
}

/**
 * Parse a PromptScript file into the canonical AST, throwing on error.
 */
export function parseCanonicalFileOrThrow(
  filePath: string,
  options: Omit<ParseOptions, 'filename'> = {}
): CanonicalProgram {
  const result = parseCanonicalFile(filePath, options);
  if (!result.ast || result.errors.length > 0) {
    throw result.errors[0]!;
  }
  return result.ast;
}

/**
 * Compatibility alias for parseCanonicalFileOrThrow.
 */
export function parseFileCanonicalOrThrow(
  filePath: string,
  options: Omit<ParseOptions, 'filename'> = {}
): CanonicalProgram {
  return parseCanonicalFileOrThrow(filePath, options);
}
