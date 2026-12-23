import { Lexer, ILexingResult } from 'chevrotain';
import { allTokens, TextBlock } from './tokens.js';
import { TRIPLE_QUOTED } from './text-block.js';

/**
 * PromptScript Lexer instance.
 * Uses full position tracking for accurate source locations.
 */
export const PSLexer = new Lexer(allTokens, {
  ensureOptimizations: true,
  positionTracking: 'full',
});

/**
 * Reads only `"""` text blocks, as the language did before long fences. The
 * clone keeps the token type index, so the parser takes its tokens.
 *
 * @internal
 */
export const TripleQuoteLexer = new Lexer(
  allTokens.map((type) => (type === TextBlock ? { ...type, PATTERN: TRIPLE_QUOTED } : type)),
  { positionTracking: 'full' }
);

/**
 * Tokenize PromptScript source code.
 *
 * @param source - Source code to tokenize
 * @returns Lexing result with tokens and any errors
 */
export function tokenize(source: string): ILexingResult {
  return PSLexer.tokenize(source);
}
