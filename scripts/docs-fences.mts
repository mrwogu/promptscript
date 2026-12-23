// Fences close with at least as many backticks as they open with, so a longer
// fence can hold a shorter one. The lookbehind keeps a match from starting
// inside a longer run.

/** PromptScript code blocks. Group 1 is the fence, group 2 the code. */
export const CODE_BLOCK_REGEX = /(?<!`)(`{3,})(?:prs|promptscript)(?:[ \t][^\n]*)?\n([\s\S]*?)\1/g;

/**
 * Output blocks: `<!-- output:TARGET for="META_ID" [file="PATH"] -->`, then a
 * fence and an optional `<!-- /output -->`. The closing fence has its own line.
 * Group 4 is the fence, group 5 the
 * expected output.
 */
export const OUTPUT_BLOCK_REGEX =
  /<!-- output:(\w+) for="([^"]+)"(?: file="([^"]+)")? -->\s*(`{3,})(?:markdown|md|yaml)?\n((?:.*\n)*?)[ \t]*\4`*[ \t]*(?![^\r\n])(?:\s*<!-- \/output -->)?/g;
