import { parse, tokenize } from '@promptscript/parser';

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
}

const PATH_TOKENS = new Set(['PathReference', 'RelativePath', 'UrlPath', 'SshPath']);
const USE_LINE = /^(\uFEFF?[ \t]*)(@use (.*))$/gm;

/** Index of the `)` that closes the list opened at `open`, if it is closed. */
function closingParen(tokens: readonly { image: string }[], open: number): number | undefined {
  let depth = 0;
  for (let index = open; index < tokens.length; index++) {
    const { image } = tokens[index]!;
    if (image === '(') depth++;
    if (image === ')' && --depth === 0) return index;
  }
  return undefined;
}

/** The path and length of the `@use` or `@inherit` that `source` starts with. */
function readImport(source: string): { path?: string; length: number } {
  const { tokens } = tokenize(source);
  const path = tokens[2];
  if (!path || !PATH_TOKENS.has(path.tokenType.name)) return { length: 0 };
  let last = 2;
  if (tokens[3]?.image === '(') {
    const close = closingParen(tokens, 3);
    // An unclosed list takes only the line of the path.
    if (close === undefined) {
      const newline = source.indexOf('\n');
      return { path: path.image, length: newline < 0 ? source.length : newline };
    }
    last = close;
  }
  if (tokens[last + 1]?.image === 'as') last += 2;
  if (tokens[last + 1]?.image === 'into') last += 2;
  const token = tokens[Math.min(last, tokens.length - 1)]!;
  return { path: path.image, length: token.endOffset! + 1 };
}

/** The `@use` lines of a source that does not parse, so that none gets lost. */
function lineImports(source: string): UseImport[] {
  const matches = [...source.matchAll(USE_LINE)];
  return matches.map((match, index) => {
    const start = match.index + match[1]!.length;
    const next = matches[index + 1]?.index ?? source.length;
    const read = readImport(source.slice(start, next));
    const rest = match[3]!.split(/\sas\s/)[0]!.trim();
    return {
      path: read.path ?? rest,
      start,
      end: start + (read.path ? read.length : match[2]!.trimEnd().length),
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
    ...contents.flatMap((content) => ('inlineUses' in content ? (content.inlineUses ?? []) : [])),
    ...replaced.flatMap((entry) => (entry.type === 'InlineUseEntry' ? [entry.declaration] : [])),
  ];
  const declarations = [
    ...ast.uses.map((use) => ({ use, topLevel: true })),
    ...inline.map((use) => ({ use, topLevel: false })),
  ].sort((a, b) => a.use.loc.offset! - b.use.loc.offset!);
  // Each import is read up to the next one, so the file is lexed only once.
  const uses = declarations.map(({ use, topLevel }, index) => {
    const start = use.loc.offset!;
    const read = readImport(
      source.slice(start, declarations[index + 1]?.use.loc.offset ?? source.length)
    );
    return { path: use.path.raw, start, end: start + read.length, topLevel };
  });

  const inherit = ast.inherit;
  if (!inherit) return { valid: true, uses };
  const start = inherit.loc.offset!;
  const read = readImport(
    source.slice(
      start,
      declarations.find(({ use }) => use.loc.offset! > start)?.use.loc.offset ?? source.length
    )
  );
  return {
    valid: true,
    uses,
    inherit: { path: inherit.path.raw, start, end: start + read.length },
  };
}
