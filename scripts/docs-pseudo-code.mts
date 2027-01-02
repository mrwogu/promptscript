// Tells pseudo code from real PromptScript in the docs, for the highlight check.

// Uses .js extension per swc-node convention (see check-grammar.mts for reference)
import { TextBlock, tokenize } from '../packages/parser/src/lexer/index.js';
import { longFenceLength } from '../packages/parser/src/lexer/text-block.js';

/** A line which opens a code fence. The name of the language has no backtick. */
const OPENING_FENCE = /^(`{3,})[^`]*$/;

/** The lines of a text block which are not in a code fence. */
function withoutFencedCode(text: string): string {
  const kept: string[] = [];
  let fence = '';
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (fence === '') {
      fence = OPENING_FENCE.exec(trimmed)?.[1] ?? '';
      if (fence === '') kept.push(line);
    } else if (trimmed.startsWith(fence) && /^`+$/.test(trimmed)) {
      // Only a line of at least as many backticks and nothing else ends the code
      fence = '';
    }
  }
  return kept.join('\n');
}

/**
 * The PromptScript of a snippet and the text of its prompts, without the code in them.
 *
 * The lexer knows where a text block ends, so a fence which is still open there ends too.
 */
export function withoutCode(snippet: string): string {
  let own = '';
  let position = 0;
  for (const { tokenType, image, startOffset } of tokenize(snippet).tokens) {
    if (tokenType !== TextBlock) continue;
    const quotes = longFenceLength(image) ?? 3;
    own += snippet.slice(position, startOffset);
    own += withoutFencedCode(image.slice(quotes, image.length - quotes));
    position = startOffset + image.length;
  }
  return own + snippet.slice(position);
}

/**
 * Snippets that spell out the shape of the language rather than real code. In code of another
 * language three dots can be real syntax, such as a spread.
 */
export function isPseudoCode(snippet: string): boolean {
  const own = withoutCode(snippet);
  return own.includes('...') || own.includes('[as alias]');
}
