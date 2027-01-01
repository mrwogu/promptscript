import type { CstNode, ILexingError, ILexingResult, IToken, Lexer } from 'chevrotain';
import { PSLexer, TripleQuoteLexer, lex, tokenize } from './lexer/lexer.js';
import { findQuoteHint, longFenceLength } from './lexer/text-block.js';
import { LBrace, Meta, RBrace, TextBlock } from './lexer/tokens.js';
import { collectComments, type Comment } from './comments.js';
import { acquireParser, releaseParser } from './grammar/parser-pool.js';
import { emptyNode, recoverSource } from './grammar/recover.js';
import type { OffsetRange } from './ranges.js';
import { createVisitor, type EnvProvider } from './grammar/visitor.js';
import { describeParseErrors, visible } from './grammar/error-messages.js';
import type { CanonicalProgram, Program } from '@promptscript/core';
import {
  ParseError,
  SYNTAX_FEATURES,
  compareVersions,
  createCanonicalProgram,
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
   * Return an AST also for a broken source, next to its errors. Defaults to false.
   * Such an AST misses parts of the source, so check `errors` before it is compiled.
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
  /**
   * The parsed AST, or null when there are errors and tolerant=false. With tolerant=true it is
   * there for each source, a broken declaration has what is known of it.
   */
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
  /**
   * The canonical AST, or null when there are errors and tolerant=false. With tolerant=true it is
   * there for each source, a broken declaration has what is known of it.
   */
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
  const { ast, errors, comments } = readSource(source, options).result;
  return { ast, errors, comments };
}

/** A result with the syntax tree it was made of. */
interface Reading extends CanonicalParseResult {
  syntax?: {
    lexResult: ILexingResult;
    cst: CstNode;
    isRecovered: boolean;
    /** What the visitor refuses in the declarations which parse as they are. */
    refused: readonly ParseError[];
  };
}

/** Without such a line there is no long fence, so there is nothing to read another way. */
const MAY_HOLD_FENCE = /"{4}[ \t]*\r?\n/;

/**
 * Pick how to read the source and parse it. The pick is made without
 * interpolation, so the env provider only sees the reading that is returned.
 *
 * @internal
 */
export function readSource(
  source: string,
  options: ParseOptions
): { result: Reading; tripleQuotesOnly: boolean } {
  if (!options.interpolateEnv || !MAY_HOLD_FENCE.test(source)) {
    return pickReading(source, options);
  }
  const { tripleQuotesOnly } = pickReading(source, { ...options, interpolateEnv: false });
  const lexer = tripleQuotesOnly ? TripleQuoteLexer : PSLexer;
  const result = parseSource(source, options, lexer);
  return { result: withQuoteHint(result, source, options.filename), tripleQuotesOnly };
}

const readNow = <T>(read: () => T): T => read();

/** Nothing for a source which is nested deeper than the stack allows. */
function readOrNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/**
 * Parse with long fences. A source that is also valid with only `"""` blocks was
 * written before long fences and keeps that meaning, unless it declares a syntax
 * version that has them.
 */
function pickReading(
  source: string,
  options: ParseOptions
): { result: Reading; tripleQuotesOnly: boolean } {
  const result = parseSource(source, options, PSLexer);
  const failed = result.errors.length > 0;
  const read = options.tolerant || options.recovery ? readOrNull : readNow;
  // The declared version is taken from the long fence reading, the one it would select.
  if (
    MAY_HOLD_FENCE.test(source) &&
    !declaresLongFences(failed ? read(() => parseMetaOnly(source)) : result.ast)
  ) {
    const strict = { ...options, tolerant: false, recovery: false };
    const older = read(() => parseSource(source, strict, TripleQuoteLexer));
    if (older?.errors.length === 0) return { result: older, tripleQuotesOnly: true };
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
function withQuoteHint(result: Reading, source: string, filename = '<unknown>'): Reading {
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

/** @internal */
export function toLexError(err: ILexingError, source: string, filename: string): ParseError {
  // Chevrotain lexer errors always have line/column when source has content
  return new ParseError(describeLexError(source, err.offset), {
    file: filename,
    line: err.line!,
    column: err.column!,
  });
}

/**
 * Parse tokens and describe the errors.
 *
 * @internal
 */
export function parseTokens(
  tokens: IToken[],
  source: string,
  filename: string,
  errorLimit = Infinity
): { cst: CstNode; errors: ParseError[]; brokenAt: number } {
  const requestParser = acquireParser();
  try {
    requestParser.source = source;
    const cst = requestParser.parseUpTo(errorLimit, tokens);

    // The end of the file has the offset -1
    const places = requestParser.errors.map(({ token }) => token.startOffset);
    const brokenAt = places.find((offset) => offset >= 0) ?? Infinity;

    // Errors must be drained before release because releasing resets the instance
    const parseAgain = (fixed: IToken[]): typeof requestParser.errors => {
      requestParser.parseUpTo(errorLimit, fixed);
      return requestParser.errors;
    };
    // One more parse of a source with too many errors would cost what the limit saves
    const repair = cst ? parseAgain : undefined;
    const errors = describeParseErrors(requestParser.errors, tokens, repair, source)
      .slice(0, errorLimit)
      .map(
        ({ message, line, column }) => new ParseError(message, { file: filename, line, column })
      );
    // A tree with errors is read once more by its declarations, so none is needed here
    return { cst: cst ?? emptyNode('program'), errors, brokenAt };
  } finally {
    releaseParser(requestParser);
  }
}

/** Nobody reads more errors of one file in an editor. */
const MAX_TOLERANT_ERRORS = 1000;

/**
 * The same, but nesting which is too deep for the parser is an error like any other, and the
 * parser stops after many errors.
 *
 * @internal
 */
export function parseTokensTolerant(
  tokens: IToken[],
  source: string,
  filename: string
): ReturnType<typeof parseTokens> {
  try {
    return parseTokens(tokens, source, filename, MAX_TOLERANT_ERRORS);
  } catch {
    const error = new ParseError('The source is nested too deep to read it.', {
      file: filename,
      line: 1,
      column: 1,
    });
    return { cst: emptyNode('program'), errors: [error], brokenAt: 0 };
  }
}

/** A visitor with the interpolation settings of one request. */
function visitorFor({
  interpolateEnv = false,
  envProvider,
}: ParseOptions): ReturnType<typeof createVisitor> {
  const requestVisitor = createVisitor();
  requestVisitor.setInterpolateEnv(interpolateEnv);
  if (envProvider) requestVisitor.setEnvProvider(envProvider);
  else requestVisitor.resetEnvProvider();
  return requestVisitor;
}

/** The errors which are in none of the ranges. The ranges are in order. */
function errorsOutside(errors: ParseError[], ranges: readonly OffsetRange[]): ParseError[] {
  const placed = errors.map((error) => ({ error, offset: error.location!.offset! }));
  placed.sort((left, right) => left.offset - right.offset);
  let at = 0;
  const outside = placed.filter(({ offset }) => {
    while (at < ranges.length && ranges[at]!.end <= offset) at++;
    return at === ranges.length || offset < ranges[at]!.start;
  });
  return outside.map(({ error }) => error);
}

function parseSource(source: string, options: ParseOptions, lexer: Lexer): Reading {
  const { filename = '<unknown>', tolerant = false, recovery = false } = options;
  const isRecoveryMode = tolerant || recovery;
  // Lexing phase
  let lexResult = lex(lexer, source);
  const errors = lexResult.errors.map((err) => toLexError(err, source, filename));
  let comments = collectComments(lexResult, filename, source);

  if (errors.length > 0 && !isRecoveryMode) {
    return { ast: null, errors, comments };
  }

  // Parsing phase
  const parseAll = isRecoveryMode ? parseTokensTolerant : parseTokens;
  const parsed = parseAll(lexResult.tokens, source, filename);
  let { cst } = parsed;
  // Too many errors for the arguments of one call
  for (const error of parsed.errors) errors.push(error);

  const isRecovered = errors.length > 0;
  let broken: readonly OffsetRange[] = [];
  if (isRecovered) {
    if (!isRecoveryMode) return { ast: null, errors, comments };
    ({ lexResult, cst, broken } = recoverSource(source, { lexResult, brokenAt: parsed.brokenAt }));
    comments = collectComments(lexResult, filename, source);
  }

  // AST transformation phase
  try {
    const requestVisitor = visitorFor(options);
    const ast = requestVisitor.visit(cst, filename) as CanonicalProgram;
    const refused = requestVisitor
      .takeDiagnostics()
      .map(({ message, loc }) => new ParseError(message, loc));
    for (const error of refused) errors.push(error);
    if (errors.length > 0 && !isRecoveryMode) {
      return { ast: null, errors, comments };
    }
    const syntax = { lexResult, cst, isRecovered, refused: errorsOutside(refused, broken) };
    return { ast, errors, comments, syntax };
  } catch (err) {
    errors.push(
      new ParseError(`AST transformation: ${err instanceof Error ? err.message : String(err)}`, {
        file: filename,
        line: 1,
        column: 1,
      })
    );
    if (!isRecoveryMode) return { ast: null, errors, comments };
    const loc = { file: filename, line: 1, column: 1, offset: 0 };
    return {
      ast: createCanonicalProgram({ operations: [], loc }),
      errors,
      comments,
      syntax: { lexResult, cst: emptyNode('program'), isRecovered: false, refused: [] },
    };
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
