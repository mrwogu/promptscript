import { Lexer, ILexingResult } from 'chevrotain';
import { allTokens, TextBlock } from './tokens.js';
import { longFenceLength } from './text-block.js';

/**
 * PromptScript Lexer instance.
 * Uses full position tracking for accurate source locations.
 */
export const PSLexer = new Lexer(allTokens, {
  ensureOptimizations: true,
  positionTracking: 'full',
});

/**
 * Tokenize PromptScript source code.
 *
 * @param source - Source code to tokenize
 * @returns Lexing result with tokens and any errors
 */
export function tokenize(source: string): ILexingResult {
  return PSLexer.tokenize(source);
}

/**
 * Blank out every long fence text block, keeping offsets and line breaks, so a
 * scanner that only knows `"""` can read the source.
 *
 * @param source - Source code to mask
 * @returns Source of the same length in which each long fence is a `"""` block
 */
export function maskLongFences(source: string): string {
  let masked = '';
  let copied = 0;
  for (const token of tokenize(source).tokens) {
    if (token.tokenType !== TextBlock || longFenceLength(token.image) === undefined) continue;
    const blank = token.image.slice(3, -3).replaceAll(/[^\r\n]/g, ' ');
    masked += `${source.slice(copied, token.startOffset)}"""${blank}"""`;
    copied = token.startOffset + token.image.length;
  }
  return masked + source.slice(copied);
}
