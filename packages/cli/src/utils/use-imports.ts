import { parse, readTokens, tokenize } from '@promptscript/parser';

/** An import with its place in the source. */
export interface ImportSpan {
  /** Import path as written, without alias, parameters and comment. */
  path: string;
  /** Offset of the `@`. */
  start: number;
  /** Offset after the whole import. */
  end: number;
}

export interface UseImport extends ImportSpan {
  /** False for a `@use` inside a block. */
  topLevel: boolean;
}

export interface SourceImports {
  /** False when the source does not parse, so the imports come from its lines. */
  valid: boolean;
  uses: UseImport[];
  inherit?: ImportSpan;
  /**
   * Offset after the leading `@meta`, `@inherit` and `@use` declarations, 0
   * without any. Missing when the source does not parse.
   */
  header?: number;
}

const PATH_TOKENS = new Set(['PathReference', 'RelativePath', 'UrlPath', 'SshPath']);
const USE_LINE = /^(\uFEFF?[ \t]*)(@use (.*))$/gm;

type Token = ReturnType<typeof readTokens>[number];

/** Index of the `)` that closes the list opened at `open`, if it is closed. */
function closingParen(tokens: readonly Token[], open: number): number | undefined {
  let depth = 0;
  for (let index = open; index < tokens.length; index++) {
    const { image } = tokens[index]!;
    if (image === '(') depth++;
    if (image === ')' && --depth === 0) return index;
  }
  return undefined;
}

/**
 * The path and end offset of the `@use` or `@inherit` whose `@` is the token at
 * `at`.
 */
function readImport(
  source: string,
  tokens: readonly Token[],
  at: number
): { path: string; end: number } | undefined {
  const path = tokens[at + 2];
  if (!path || !PATH_TOKENS.has(path.tokenType.name)) return undefined;
  let last = at + 2;
  if (tokens[last + 1]?.image === '(') {
    const close = closingParen(tokens, last + 1);
    // An unclosed list takes only the line of the path.
    if (close === undefined) {
      const newline = source.indexOf('\n', path.startOffset);
      return { path: path.image, end: newline < 0 ? source.length : newline };
    }
    last = close;
  }
  if (tokens[last + 1]?.image === 'as') last += 2;
  if (tokens[last + 1]?.image === 'into') last += 2;
  const token = tokens[Math.min(last, tokens.length - 1)]!;
  return { path: path.image, end: token.endOffset! + 1 };
}

/** Index of the `}` of the `@meta` block that starts the tokens, or -1. */
function metaEnd(tokens: readonly Token[]): number {
  if (tokens[0]?.image !== '@' || tokens[1]?.image !== 'meta') return -1;
  let depth = 0;
  return tokens.findIndex(({ image }) => {
    if (image === '{') depth++;
    return image === '}' && --depth === 0;
  });
}

/** Offset after the declarations that come before the first block. */
function headerEnd(tokens: readonly Token[], imports: readonly ImportSpan[]): number {
  const ends = new Map(imports.map((span) => [span.start, span.end]));
  const meta = tokens[metaEnd(tokens)];
  let end = meta ? meta.endOffset! + 1 : 0;
  for (const token of tokens) {
    if (token.startOffset >= end) {
      const next = ends.get(token.startOffset);
      if (next === undefined) break;
      end = next;
    }
  }
  return end;
}

/**
 * False when the quotes that close a text block are likely the ones that open
 * the next text, because its own closing quotes are missing.
 */
function pairsUp(image: string): boolean {
  const fence = /^"{4,}(?=[ \t]*\r?\n)/.exec(image)?.[0];
  const longFence = fence !== undefined && fence.length % 3 !== 0;
  if (longFence && !image.endsWith(fence)) return false;
  const quotes = longFence ? fence.length : 3;
  const body = image.slice(quotes, -quotes).trimEnd();
  // A block that closes or opens inside the text means that it ran on.
  if (/^(?:\}|[ \t]*@\w[^\n]*\{)/m.test(body)) return false;
  const lastLine = body.slice(body.lastIndexOf('\n') + 1);
  const code = lastLine.split('#')[0]!.trimEnd();
  return !code.endsWith('{') && !code.endsWith(':');
}

/** Offsets of the text blocks, up to the first one whose quotes may not pair up. */
function textBlocks(source: string): { start: number; end: number }[] {
  const blocks: { start: number; end: number }[] = [];
  for (const token of readTokens(source)) {
    if (token.tokenType.name !== 'TextBlock') continue;
    if (!pairsUp(token.image)) break;
    blocks.push({ start: token.startOffset, end: token.endOffset! });
  }
  return blocks;
}

/**
 * The `@use` lines of a source that does not parse, so that none gets lost.
 * Lines inside a text block are left out.
 */
function lineImports(source: string): UseImport[] {
  const blocks = textBlocks(source);
  const matches = [...source.matchAll(USE_LINE)]
    .map((match) => ({ match, start: match.index + match[1]!.length }))
    .filter(({ start }) => !blocks.some((block) => start > block.start && start <= block.end));
  return matches.map(({ match, start }, index) => {
    // Lexed line by line, because an unclosed string would swallow later lines.
    const slice = source.slice(start, matches[index + 1]?.start ?? source.length);
    const read = readImport(slice, tokenize(slice).tokens, 0);
    const rest = match[3]!.split(/\sas\s/)[0]!.trim();
    return {
      path: read?.path ?? rest,
      start,
      end: start + (read?.end ?? match[2]!.trimEnd().length),
      topLevel: true,
    };
  });
}

/**
 * Get the imports of a source as the parser reads it, in source order. Text
 * that only looks like an import does not count.
 */
export function readImports(source: string, filename: string): SourceImports {
  const { ast, errors } = parse(source, { filename, tolerant: true });
  if (!ast || errors.length > 0) return { valid: false, uses: lineImports(source) };

  const contents = [...ast.blocks, ...ast.extends].map((block) => block.content);
  const replaced = (ast.overrides ?? []).flatMap(({ replacement }) =>
    replacement.type === 'BlockReplacement' ? replacement.body.entries : []
  );
  const inline = [
    ...contents.flatMap((content) => ('inlineUses' in content && content.inlineUses) || []),
    ...replaced.flatMap((entry) => (entry.type === 'InlineUseEntry' ? [entry.declaration] : [])),
  ];
  const declarations = [
    ...ast.uses.map((use) => ({ use, topLevel: true })),
    ...inline.map((use) => ({ use, topLevel: false })),
  ].sort((a, b) => a.use.loc.offset! - b.use.loc.offset!);
  const tokens = readTokens(source);
  const indexes = new Map(tokens.map((token, index) => [token.startOffset, index]));
  const span = (path: string, start: number): ImportSpan => {
    // The parser read an import here, so the tokens hold one.
    const { end } = readImport(source, tokens, indexes.get(start)!)!;
    return { path, start, end };
  };
  const uses = declarations.map(({ use, topLevel }) => ({
    ...span(use.path.raw, use.loc.offset!),
    topLevel,
  }));
  const inherit = ast.inherit && span(ast.inherit.path.raw, ast.inherit.loc.offset!);
  const header = headerEnd(tokens, inherit ? [...uses, inherit] : uses);
  return { valid: true, uses, header, ...(inherit ? { inherit } : {}) };
}
