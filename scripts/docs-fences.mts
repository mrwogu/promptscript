// Fences close with at least as many backticks as they open with, so a longer
// fence can hold a shorter one. The lookbehind keeps a match from starting
// inside a longer run.

/** PromptScript code blocks. Group 1 is the fence, group 2 the code. */
export const CODE_BLOCK_REGEX = /(?<!`)(`{3,})(?:prs|promptscript)(?:[ \t][^\n]*)?\n([\s\S]*?)\1/g;

// Built from strings, one per part of the block. \x60 is a backtick.
const OUTPUT_MARKER = String.raw`<!-- output:(\w+) for="([^"]+)"(?: file="([^"]+)")? -->\s*`;
const OUTPUT_OPENER = String.raw`(\x60{3,})(?:markdown|md|yaml)?\n`;
const OUTPUT_BODY = String.raw`((?:[^\n]*\n)*?)[ \t]*\4\x60*[ \t]*(?![^\r\n])`;
const OUTPUT_CLOSING_COMMENT = String.raw`(?:\s*<!-- \/output -->)?`;

/**
 * Output blocks: `<!-- output:TARGET for="META_ID" [file="PATH"] -->`, then a
 * fence and an optional `<!-- /output -->`. The closing fence has its own line.
 * Group 4 is the fence, group 5 the expected output.
 */
export const OUTPUT_BLOCK_REGEX = new RegExp(
  OUTPUT_MARKER + OUTPUT_OPENER + OUTPUT_BODY + OUTPUT_CLOSING_COMMENT,
  'g'
);
