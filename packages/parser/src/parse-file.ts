import { readFileSync } from 'node:fs';
import type { CanonicalProgram, Program } from '@promptscript/core';
import { ParseError } from '@promptscript/core';
import {
  parse,
  parseCanonical,
  type CanonicalParseResult,
  type ParseOptions,
  type ParseResult,
} from './parse.js';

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
    const firstError = result.errors[0]!;
    throw firstError;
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
