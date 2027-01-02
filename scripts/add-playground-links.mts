#!/usr/bin/env node --import @swc-node/register/esm-register
/**
 * Script to add "Try in Playground" links after PromptScript code examples in markdown files.
 *
 * A badge is emitted only when the snippet it encodes compiles through
 * `@promptscript/browser-compiler`, the engine the playground itself runs, with
 * the formatters a first-time visitor has enabled. Anything that would open on
 * an error gets no badge.
 *
 * An example which needs a second file of the same page takes it from the fence
 * marked with `<!-- playground-link-file: base.prs -->`, and also the marked files
 * which that file imports. A marked file with `params` gets no badge, because only
 * the file which uses it has the values. Neither does one in a folder with a
 * relative import, because a badge opens its example without the folder.
 *
 * Usage:
 *   pnpm playground:links          # Add links to all docs
 *   pnpm playground:links --check  # Check if links are up to date (CI mode)
 *   pnpm playground:links --clean  # Remove all playground links
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import LZString from 'lz-string';
import {
  LATEST_SYNTAX_VERSION,
  TARGET_DEFINITIONS,
  type KnownTarget,
} from '../packages/core/src/index.js';
import { splitImportVersion } from '../packages/core/src/index.js';
import { BUNDLED_REGISTRY, compile } from '../packages/browser-compiler/src/index.js';
import {
  PLAYGROUND_ENTRY,
  exampleFileName,
  fileForImport,
  findUnboundNames,
  isTemplateFile,
  needsItsFolder,
  readExampleFiles,
  unusedTemplates,
  withNestedFiles,
} from './docs-example-files.mjs';
import { CODE_BLOCK_REGEX } from './docs-fences.mjs';

const PLAYGROUND_BASE_URL = 'https://getpromptscript.dev/playground/';
const PLAYGROUND_DEV_URL = 'https://getpromptscript.dev/playground-dev/';

// Top-level docs directories excluded from the site build (apps/docs content config).
// Regenerating badges for unpublished pages is wasted work, so they are skipped.
const EXCLUDED_DOC_DIRS = new Set(['design', 'plans', 'superpowers']);

// Use production playground by default
const PLAYGROUND_URL = PLAYGROUND_BASE_URL;

// Marker to identify auto-generated playground links
const LINK_MARKER_START = '<!-- playground-link-start -->';
const LINK_MARKER_END = '<!-- playground-link-end -->';
const SKIP_LINK_MARKER = '<!-- playground-link-skip -->';

/**
 * Opts a fence into an error badge: the reader is meant to see it fail.
 *
 * Placed immediately before the fence, by hand. Only the author knows whether
 * the compiler error is the lesson the section teaches. Under "Missing @meta
 * Block" it is, so opening the playground on `@meta block is required` proves
 * the point. Under "Fix Shortcut Shape" it is not: that snippet compiles
 * cleanly, the page is teaching a convention, and an error badge would lie.
 */
const EXPECT_ERROR_MARKER = '<!-- playground-link-expect-error -->';

// Regex to match playground link blocks (for removal/update)
const LINK_BLOCK_REGEX = new RegExp(
  String.raw`\n?${escapeRegex(LINK_MARKER_START)}[\s\S]*?${escapeRegex(LINK_MARKER_END)}\n?`,
  'g'
);

interface ShareableState {
  files: Array<{ path: string; content: string }>;
  entry?: string;
  formatter?: string;
  version: string;
}

interface ProcessResult {
  file: string;
  added: number;
  removed: number;
  updated: number;
  /** Fences whose badge promise does not match what the compiler does. */
  problems?: string[];
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * Formatters a first-time playground visitor has enabled.
 *
 * The badge has to be validated against the same set the playground compiles
 * with on open, otherwise the gate either rejects examples that work or accepts
 * examples that fail. Mirrors `createDefaultTargets` in the playground store.
 */
function playgroundDefaultFormatters(): Array<{ name: KnownTarget }> {
  return (
    Object.entries(TARGET_DEFINITIONS) as Array<
      [KnownTarget, { features: { defaultEnabled: boolean } }]
    >
  )
    .filter(([, definition]) => definition.features.defaultEnabled)
    .map(([name]) => ({ name }));
}

const PLAYGROUND_FORMATTERS = playgroundDefaultFormatters();

/**
 * Remove common leading whitespace from all lines (dedent).
 * This is needed for code blocks inside tabbed content which have extra indentation.
 */
function dedent(text: string): string {
  const lines = text.split('\n');

  // Find minimum indentation (ignoring empty lines)
  let minIndent = Infinity;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const match = line.match(/^(\s*)/);
    if (match) {
      minIndent = Math.min(minIndent, match[1].length);
    }
  }

  // If no indentation found or infinite, return as-is
  if (minIndent === Infinity || minIndent === 0) {
    return text;
  }

  // Remove the common indentation from all lines
  return lines.map((line) => line.slice(minIndent)).join('\n');
}

/**
 * Encode playground state to URL-safe string (same as playground uses).
 *
 * The state carries a file list, so an example that imports siblings travels
 * with them instead of arriving broken.
 */
function encodeState(files: Map<string, string>): string {
  const state: ShareableState = {
    files: [...files].map(([path, content]) => ({ path, content })),
    entry: PLAYGROUND_ENTRY,
    version: '1',
  };

  return LZString.compressToEncodedURIComponent(JSON.stringify(state));
}

/** An `@inherit`/`@use` line, split into indent and import target. */
// The capture starts on a non-space character so it cannot compete with the
// separator in front of it for the same whitespace, which is what backtracks.
const IMPORT_LINE_REGEX = /^([ \t]*)@(?:inherit|use)[ \t]+(\S.*)$/;

/** An `@inherit` line. */
const INHERIT_LINE_REGEX = /^[ \t]*@inherit[ \t]/;

/** An entry with no fields, such as `review: {}`, which names a skill of the parent. */
const EMPTY_ENTRY_REGEX = /^[ \t]+([\w-]+):[ \t]*\{[ \t]*\}[ \t]*(?:#.*)?$/gm;

/** A `@skills` block of several lines. Its closing brace is the first one without an indent. */
const SKILLS_BLOCK_REGEX = /^@skills[ \t]*\{.*?^\}/gms;

/**
 * Take the import target off the rest of an import line.
 *
 * A parameter list holds spaces, so stopping at the first one truncates
 * `./phases/triage(severity: "critical")` to `./phases/triage(severity:` and the
 * placeholder lands under that name instead of the one the compiler resolves.
 * Whitespace only ends the target outside parentheses, which also leaves an
 * `as alias` suffix and a trailing comment behind.
 */
function readImportTarget(rest: string): string {
  let depth = 0;
  for (let index = 0; index < rest.length; index++) {
    const character = rest[index]!;
    if (character === '(') {
      depth++;
    } else if (character === ')' && depth > 0) {
      depth--;
      if (depth === 0) {
        return rest.slice(0, index + 1);
      }
    } else if (depth === 0 && (character === ' ' || character === '\t')) {
      return rest.slice(0, index);
    }
  }
  return rest;
}

/** Explicit URL or scp-style git target. */
const URL_TARGET_REGEX = /^(?:https?:\/\/|git@)/;

/** Host-style git target such as `github.com/acme/agent-skills`. */
const HOST_TARGET_REGEX = /^[\w-]+(?:\.[\w-]+)+\//;

/** Paths the bundled playground registry already answers, without the extension. */
const BUNDLED_REGISTRY_IDS = new Set(
  Object.keys(BUNDLED_REGISTRY).map((path) => path.replace(/\.prs$/, ''))
);

/**
 * Classify an import target by what the playground would have to supply, or
 * null when it already resolves on its own.
 *
 * Kept as small separate tests rather than one alternation-heavy pattern, which
 * is both easier to follow and cheap to extend with a new target shape.
 */
function unresolvedImportKind(target: string): 'registry' | 'remote' | 'local' | null {
  if (BUNDLED_REGISTRY_IDS.has(target)) {
    // Already in the bundled registry, so it resolves untouched.
    return null;
  }
  if (target.startsWith('@')) {
    return 'registry';
  }
  if (target.startsWith('./') || target.startsWith('../')) {
    return 'local';
  }
  return URL_TARGET_REGEX.test(target) || HOST_TARGET_REGEX.test(target) ? 'remote' : null;
}

/** Split `./phases/triage(severity: "high")` into target and argument text. */
const PARAMETERIZED_TARGET_REGEX = /^([^(]+)\((.*)\)$/;

/** A bare parameter name. Anchored, so it cannot backtrack. */
const PARAMETER_NAME_REGEX = /^[A-Za-z_]\w*$/;

interface ImportTarget {
  /** Target without its argument list. */
  path: string;
  /** Argument names and the literal each call site passes. */
  args: Array<{ name: string; literal: string }>;
}

/** Split on commas outside a quoted literal. */
function splitArguments(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const character of text) {
    if (quote !== null) {
      current += character;
      if (character === quote) quote = null;
    } else if (character === '"' || character === "'") {
      quote = character;
      current += character;
    } else if (character === ',') {
      parts.push(current);
      current = '';
    } else {
      current += character;
    }
  }
  parts.push(current);
  return parts;
}

/**
 * Read the `name: value` pairs a parameterized import passes.
 *
 * Scanned rather than matched with one pattern. Expressing this as a regular
 * expression needs character classes on both sides of the separator that
 * overlap on whitespace, which backtracks super-linearly; a scan is linear by
 * construction and says what it does.
 */
function parseArguments(text: string): ImportTarget['args'] {
  const args: ImportTarget['args'] = [];
  for (const part of splitArguments(text)) {
    const colon = part.indexOf(':');
    if (colon === -1) continue;
    const name = part.slice(0, colon).trim();
    const literal = part.slice(colon + 1).trim();
    if (literal !== '' && PARAMETER_NAME_REGEX.test(name)) {
      args.push({ name, literal });
    }
  }
  return args;
}

function parseImportTarget(target: string): ImportTarget {
  const match = PARAMETERIZED_TARGET_REGEX.exec(target);
  if (match === null) {
    return { path: target, args: [] };
  }
  return { path: match[1]!, args: parseArguments(match[2]!) };
}

/**
 * Virtual file name for a supplied import.
 *
 * Registry and remote targets resolve as `<target>.prs`, which is how the
 * bundled registry is keyed. Local targets keep their path, and an extension is
 * added only when the import omitted one.
 */
function stubFileName(kind: 'registry' | 'remote' | 'local', path: string): string {
  // The playground drops the version of a registry import only
  const file = kind === 'registry' ? splitImportVersion(path).path : path;
  const cleaned = kind === 'local' ? file.replace(/^\.\//, '') : file;
  return /\.(?:prs|md)$/.test(cleaned) ? cleaned : `${cleaned}.prs`;
}

const STUB_NOTICE =
  '# Supplied so the example runs here. Not part of the documentation, and not a real package.';

/** `params` entry per call-site argument, typed from the literal it was given. */
function stubParamsBlock(args: ImportTarget['args']): string {
  if (args.length === 0) {
    return '';
  }
  const entries = args.map(({ name, literal }) => {
    const isQuoted = literal.startsWith('"') || literal.startsWith("'");
    if (isQuoted) return `    ${name}?: string = "example"`;
    if (literal === 'true' || literal === 'false') return `    ${name}?: boolean = false`;
    return Number.isNaN(Number(literal))
      ? `    ${name}?: string = "example"`
      : `    ${name}?: number = 0`;
  });
  return `  params: {\n${entries.join('\n')}\n  }\n`;
}

function stubSkill(name: string): string {
  return `  ${name}: { description: "Placeholder skill" content: "Placeholder ${name} content" }`;
}

/**
 * Minimal stand-in for an import the playground cannot fetch.
 *
 * Declaring the parameters the call site passes matters for more than getting
 * past validation: the caller's own values then interpolate into the output, so
 * a parameterized example still demonstrates its real arguments.
 *
 * The blocks are generic but not empty, because an example that overrides or
 * extends a path needs that path to exist in the parent. For the same reason a
 * parent has each of `skills`.
 */
function stubContent(fileName: string, target: ImportTarget, skills: readonly string[]): string {
  if (fileName.endsWith('.md')) {
    return `<!-- ${STUB_NOTICE.replace(/^# /, '')} -->\n\n# ${target.path}\n\nPlaceholder content.\n`;
  }
  // A local target keeps its path in the import but not in the id, where a
  // leading ./ would only look like a mistake.
  const id = target.path.replace(/^\.{1,2}\//, '');
  return [
    STUB_NOTICE,
    '@meta {',
    `  id: "${id}"`,
    `  syntax: "${LATEST_SYNTAX_VERSION}"`,
    '  mixin: true',
    stubParamsBlock(target.args).replace(/\n$/, ''),
    '}',
    '',
    '@standards {',
    '  code: ["Placeholder standard"]',
    '  testing: ["Placeholder standard"]',
    '}',
    '',
    '@restrictions {',
    '  - "Placeholder restriction"',
    '}',
    '',
    ...(skills.length > 0 ? ['@skills {', ...skills.map(stubSkill), '}'] : []),
  ]
    .filter((line) => line !== '')
    .join('\n');
}

/**
 * Supply a stand-in file for every import the playground cannot fetch, and
 * comment out the ones no stand-in fits.
 *
 * Commenting them all out was the old behaviour and it cost real examples: an
 * `@inherit` line is often the whole point of the section, and disabling it left
 * either a broken badge or a demonstration of nothing. The playground state can
 * carry several files, so the imports stay live and travel with a placeholder.
 */
function supplyUnresolvedImports(
  code: string,
  pageFiles: ReadonlyMap<string, string>
): { code: string; stubs: Map<string, string> } {
  const stubs = new Map<string, string>();
  const skillBlocks = [...code.matchAll(SKILLS_BLOCK_REGEX)].map(([block]) => block).join('\n');
  const named = [...skillBlocks.matchAll(EMPTY_ENTRY_REGEX)].map((match) => match[1]!);
  const lines = code.split('\n').map((line) => {
    const match = IMPORT_LINE_REGEX.exec(line);
    if (match === null) {
      return line;
    }
    const target = parseImportTarget(readImportTarget(match[2]!));
    const kind = unresolvedImportKind(target.path);
    if (kind === null) {
      return line;
    }
    const fileName = stubFileName(kind, target.path);
    // A traversing path would escape the virtual project, and the entry name
    // would have the placeholder overwrite the example itself, so both stay
    // disabled rather than producing a state that is quietly wrong.
    if (fileName.startsWith('..') || fileName === PLAYGROUND_ENTRY) {
      return `${match[1]}# ${line.trim()}  # (${kind} - disabled for playground)`;
    }
    stubs.set(
      fileName,
      fileForImport(pageFiles, fileName, target.args.length > 0) ??
        stubContent(fileName, target, INHERIT_LINE_REGEX.test(line) ? named : [])
    );
    return line;
  });
  return { code: lines.join('\n'), stubs };
}

/**
 * Turn a documentation snippet into a playground state.
 *
 * The playground resolves against a small bundled registry and whatever files
 * the state carries, so anything needing a network fetch has to be supplied.
 * An import of a marked file of the page gets that file, any other import a
 * placeholder; only what no placeholder fits, such as a
 * path traversing out of the project, is commented out. The `@meta` header is
 * added when the fragment has none.
 */
function prepareCodeForPlayground(
  code: string,
  pageFiles: ReadonlyMap<string, string>
): PreparedSnippet {
  const supplied = supplyUnresolvedImports(code, pageFiles);
  const files = new Map<string, string>([[PLAYGROUND_ENTRY, withPlaygroundMeta(supplied.code)]]);
  for (const [path, content] of withNestedFiles(supplied.stubs, pageFiles)) {
    files.set(path, content);
  }
  return {
    files,
    // The header alone is not a demonstration, so it does not count as content.
    demonstratesExample: hasActiveCode(withoutMetaBlock(supplied.code)),
  };
}

/** A snippet rewritten for the playground, plus whether it is still worth linking. */
interface PreparedSnippet {
  /** Entry file first, then the files it imports. */
  files: Map<string, string>;
  /**
   * False when nothing of the example is left to demonstrate.
   *
   * Such a snippet still compiles once the `@meta` header is supplied, so the
   * badge would open without an error and show an empty project. A button that
   * promises a demonstration and delivers nothing is worse than no button, so
   * these get skipped.
   */
  demonstratesExample: boolean;
}

/**
 * Drop the `@meta` block, leaving only the blocks the example demonstrates.
 *
 * Braces are counted rather than regex-matched so a nested shape inside the
 * header cannot end the block early.
 */
function withoutMetaBlock(code: string): string {
  const start = code.search(META_BLOCK_REGEX);
  if (start === -1) {
    return code;
  }
  let depth = 0;
  for (let index = code.indexOf('{', start); index < code.length; index++) {
    if (code[index] === '{') {
      depth++;
    } else if (code[index] === '}') {
      depth--;
      if (depth === 0) {
        return code.slice(0, start) + code.slice(index + 1);
      }
    }
  }
  return code.slice(0, start);
}

/** True when some line is neither blank nor a comment. */
function hasActiveCode(code: string): boolean {
  return code.split('\n').some((line) => {
    const trimmed = line.trim();
    return trimmed !== '' && !trimmed.startsWith('#');
  });
}

const META_BLOCK_REGEX = /^[ \t]*@meta\s*\{/m;

/**
 * Give a snippet the `@meta` block the compiler requires, when it has none.
 *
 * Most documentation examples show a single block to explain one feature, so
 * they carry no `@meta` and cannot compile on their own - that alone accounted
 * for 169 badges that opened on `@meta block is required`. Supplying the header
 * here keeps the badge working without padding every fragment in the docs with
 * four lines of boilerplate that would distract from what the example teaches.
 *
 * The header is commented as added, in the same spirit as the disabled imports
 * above, so nobody mistakes it for part of the documented example.
 */
function withPlaygroundMeta(code: string): string {
  if (META_BLOCK_REGEX.test(code)) {
    return code;
  }
  return [
    '# @meta added so this fragment compiles on its own in the playground',
    '@meta {',
    '  id: "example"',
    `  syntax: "${LATEST_SYNTAX_VERSION}"`,
    '}',
    '',
    code,
  ].join('\n');
}

interface PlaygroundRun {
  compiles: boolean;
  /** Names printed as `{{name}}`, because nothing gave them a value. */
  unboundNames: string[];
}

/**
 * Compile a prepared snippet the way the playground would.
 *
 * This is the badge gate. Static heuristics can only approximate "will the
 * playground run this", and the approximation was wrong often enough to ship
 * badges that opened on `@meta block is required` or on a failed clone. Running
 * the playground's own compiler answers it exactly.
 */
async function runInPlayground(files: Map<string, string>): Promise<PlaygroundRun> {
  try {
    const result = await compile(files, PLAYGROUND_ENTRY, {
      formatters: PLAYGROUND_FORMATTERS,
      bundledRegistry: true,
    });
    const outputs = [...result.outputs.values()].map((output) => output.content);
    return { compiles: result.success, unboundNames: findUnboundNames(outputs) };
  } catch {
    // A snippet that makes the compiler throw cannot carry a working badge.
    return { compiles: false, unboundNames: [] };
  }
}

/**
 * Generate the playground URL for an already prepared snippet.
 *
 * Takes the prepared file set rather than raw code so the encoded state is
 * byte-for-byte what `runInPlayground` validated.
 */
function playgroundUrlFor(files: Map<string, string>): string {
  return `${PLAYGROUND_URL}?s=${encodeState(files)}`;
}

/** Badge wording and colour per outcome the reader should expect. */
const BADGE_STYLES = {
  runs: { label: 'Try_in-Playground', colour: 'blue', alt: 'Try in Playground' },
  fails: {
    label: 'See_the_error_in-Playground',
    colour: 'red',
    alt: 'See the error in Playground',
  },
} as const;

/**
 * Create the markdown link block.
 *
 * An example that is meant to fail gets its own wording and colour. The same
 * blue "Try in Playground" on a snippet that opens on an error reads as a broken
 * button rather than a demonstration.
 */
function createLinkBlock(url: string, outcome: keyof typeof BADGE_STYLES): string {
  const { label, colour, alt } = BADGE_STYLES[outcome];
  // Using a styled link that works in both GitHub and MkDocs.
  // Blank line before the block and no trailing newline keep the output
  // Prettier-stable, so `format:check` and `playground:links --check` agree.
  return `

${LINK_MARKER_START}
<a href="${url}" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/${label}-${colour}?style=flat-square" alt="${alt}" />
</a>
${LINK_MARKER_END}`;
}

function shouldSkipPlaygroundLink(content: string, offset: number): boolean {
  return content.slice(0, offset).trimEnd().endsWith(SKIP_LINK_MARKER);
}

function expectsPlaygroundError(content: string, offset: number): boolean {
  return content.slice(0, offset).trimEnd().endsWith(EXPECT_ERROR_MARKER);
}

/** Prose that introduces the following example as something not to do. */
const NEGATIVE_EXAMPLE_REGEX = /(?:^\**\s*(?:wrong|incorrect|bad|avoid|don't|do not|never)\b)|❌/i;

/**
 * True when the line right before the fence presents it as a mistake.
 *
 * A "Try in Playground" button on an anti-pattern misleads either way. When the
 * snippet happens to compile, the badge tells the reader that what the page just
 * called wrong actually works, and supplying a `@meta` header makes that more
 * likely rather than less: the "Missing @meta Block" example under Common
 * Mistakes compiles cleanly once the very header it is criticised for lacking is
 * added. When the snippet does not compile the badge is simply broken. Neither
 * is worth shipping, so negative examples get no badge.
 */
/**
 * A comment inside the snippet marking part of it as what not to do.
 *
 * Restricted to comment lines so a restriction like `- "Never log secrets"` is
 * not mistaken for one.
 */
const INLINE_NEGATIVE_REGEX =
  /^[ \t]*#.*(?:❌|\b(?:bad|wrong|avoid|incorrect|don't|do not|never)\b)/im;

/**
 * True when the snippet itself contains both what to do and what not to do.
 *
 * Those fences carry a `# ✅ Good` half and a `# ❌ Bad` half, and one badge
 * cannot speak for both. Supplying the placeholder files makes it worse than it
 * used to be: the bad imports now resolve, so the badge actively demonstrates
 * that the thing the fence labels Bad works fine.
 */
function containsNegativeExample(code: string): boolean {
  return INLINE_NEGATIVE_REGEX.test(code);
}

function precedesNegativeExample(content: string, offset: number): boolean {
  const lead = content
    .slice(0, offset)
    .split('\n')
    .findLast((line) => line.trim() !== '');
  return lead !== undefined && NEGATIVE_EXAMPLE_REGEX.test(lead.trim());
}

/**
 * Parse a markdown fence line: backtick count and info string, or null when
 * the line does not open or close a fence. Manual parsing avoids the
 * super-linear backtracking a backtick-plus-anything regex would have.
 */
function parseFence(line: string): { length: number; info: string } | null {
  if (!line.startsWith('```')) {
    return null;
  }
  let length = 3;
  while (length < line.length && line[length] === '`') {
    length++;
  }
  return { length, info: line.slice(length).trim() };
}

/**
 * Find ```prs / ```promptscript fence lines that must not get playground links:
 * - fences nested inside another fence (example content, not runnable code)
 * - fences of four or more backticks, where the code block regex would stop at
 *   the first inner ``` and corrupt the example
 * Returns the character range of each such fence's opening line.
 */
function findUnlinkableFenceLines(content: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const stack: number[] = []; // lengths of currently open fences, in backticks
  let offset = 0;

  for (const line of content.split('\n')) {
    const fence = parseFence(line);
    if (fence) {
      const { length, info } = fence;
      const [lang] = info.split(/\s+/);
      const isPrs = lang === 'prs' || lang === 'promptscript';
      const openLength = stack.at(-1);
      if (openLength !== undefined && length >= openLength) {
        stack.pop();
      } else {
        stack.push(length);
        if (isPrs && (stack.length > 1 || length !== 3)) {
          ranges.push([offset, offset + line.length]);
        }
      }
    }
    offset += line.length + 1;
  }

  return ranges;
}

/**
 * Return the playground-ready code for a matched block, or null when the block
 * must not carry a link: skip marker, unsafe fence, or an empty example.
 *
 * Whether the snippet actually runs is decided by `runInPlayground`, not
 * here. The shape-guessing this function used to do ("looks complete", "longer
 * than 30 characters") let 169 snippets without an `@meta` block through.
 */
function extractLinkableCode(
  content: string,
  codeContent: string,
  offset: number,
  unlinkableFences: Array<[number, number]>
): string | null {
  if (shouldSkipPlaygroundLink(content, offset)) {
    return null;
  }
  // A negative example is skipped unless the author opted it into an error badge.
  if (precedesNegativeExample(content, offset) && !expectsPlaygroundError(content, offset)) {
    return null;
  }

  // Skip fences we cannot link safely (nested or 4+ backticks)
  if (unlinkableFences.some(([start, end]) => offset >= start && offset < end)) {
    return null;
  }

  // Dedent first (removes common leading whitespace from tabbed content), then trim
  const trimmedCode = dedent(codeContent).trim();

  // Skip empty or very short examples
  if (trimmedCode.length < 10) {
    return null;
  }

  if (containsNegativeExample(trimmedCode)) {
    return null;
  }

  return trimmedCode;
}

/** One `prs`/`promptscript` fence considered for a badge. */
interface LinkCandidate {
  /** Full fence text, so the badge can be appended straight after it. */
  block: string;
  /** Offset of the fence within the link-free content. */
  offset: number;
  /** Playground-ready file set, or null when static rules already rejected it. */
  preparedFiles: Map<string, string> | null;
  /** True when the reader is meant to land on a compile error. */
  expectsError: boolean;
  /** 1-based line of the fence, for reporting. */
  line: number;
}

/**
 * Build the playground state for one fence, or null when it carries no badge.
 *
 * An error badge is encoded verbatim. Supplying a `@meta` header or a placeholder
 * import would repair the very mistake the reader came to see: the
 * "Missing @meta Block" example compiles fine once the header is added.
 */
function prepareCandidate(
  linkableCode: string | null,
  expectsError: boolean,
  pageFiles: ReadonlyMap<string, string>
): PreparedSnippet | null {
  if (linkableCode === null) {
    return null;
  }
  if (!expectsError) {
    return prepareCodeForPlayground(linkableCode, pageFiles);
  }
  return { files: new Map([[PLAYGROUND_ENTRY, linkableCode]]), demonstratesExample: true };
}

function collectLinkCandidates(
  content: string,
  unlinkableFences: Array<[number, number]>
): LinkCandidate[] {
  const candidates: LinkCandidate[] = [];
  const pageFiles = readExampleFiles(content);
  CODE_BLOCK_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CODE_BLOCK_REGEX.exec(content)) !== null) {
    const name = exampleFileName(content, match.index);
    const opensOnlyWithOthers =
      name !== undefined && (isTemplateFile(match[2]!) || needsItsFolder(name, match[2]!));
    const linkableCode = opensOnlyWithOthers
      ? null
      : extractLinkableCode(content, match[2]!, match.index, unlinkableFences);
    const expectsError = expectsPlaygroundError(content, match.index);
    const prepared = prepareCandidate(linkableCode, expectsError, pageFiles);
    candidates.push({
      block: match[0],
      offset: match.index,
      preparedFiles: prepared?.demonstratesExample ? prepared.files : null,
      expectsError,
      line: content.slice(0, match.index).split('\n').length,
    });
  }
  return candidates;
}

/**
 * Splice a badge in after every candidate that behaves as its badge promises.
 *
 * A normal badge needs the snippet to compile. An error badge needs it to fail,
 * and a snippet that compiles instead is reported: the page claims the example is
 * wrong while the compiler accepts it, which is worth someone's attention rather
 * than a silently dropped badge.
 */
async function insertPlaygroundLinks(
  content: string,
  candidates: LinkCandidate[]
): Promise<{ content: string; added: number; problems: string[] }> {
  const runs = await Promise.all(
    candidates.map(async (candidate) =>
      candidate.preparedFiles === null
        ? { compiles: false, unboundNames: [] }
        : runInPlayground(candidate.preparedFiles)
    )
  );

  let result = '';
  let cursor = 0;
  let added = 0;
  const opened: ReadonlyMap<string, string>[] = [];
  const problems: string[] = [];
  for (const [index, candidate] of candidates.entries()) {
    if (candidate.preparedFiles === null) continue;
    const { compiles, unboundNames } = runs[index]!;
    if (candidate.expectsError && compiles) {
      problems.push(
        `line ${candidate.line}: marked ${EXPECT_ERROR_MARKER} but the snippet compiles`
      );
      continue;
    }
    if (!candidate.expectsError && !compiles) continue;
    if (unboundNames.length > 0) {
      const slots = unboundNames.map((name) => `{{${name}}}`).join(', ');
      problems.push(
        `line ${candidate.line}: the result prints ${slots}. ` +
          `Mark the file with \`<!-- playground-link-file: NAME.prs -->\` and show the file which gives the value, or use ${SKIP_LINK_MARKER}`
      );
    }
    const blockEnd = candidate.offset + candidate.block.length;
    result +=
      content.slice(cursor, blockEnd) +
      createLinkBlock(
        playgroundUrlFor(candidate.preparedFiles),
        candidate.expectsError ? 'fails' : 'runs'
      );
    cursor = blockEnd;
    added++;
    opened.push(candidate.preparedFiles);
  }
  // A snippet which does not compile has no badge, so it does not open its files
  for (const name of unusedTemplates(readExampleFiles(content), opened)) {
    problems.push(`${name}: no example of the page with a badge imports this file`);
  }
  return { content: result + content.slice(cursor), added, problems };
}

type LinkChanges = Pick<ProcessResult, 'added' | 'removed' | 'updated'>;

/**
 * The badges of a page by their place, which is the length of the text before them. Other
 * badges and white space do not count, so an example has the same place in both versions.
 */
function linksByPlace(content: string): Map<number, string> {
  const links = new Map<number, string>();
  let place = 0;
  let cursor = 0;
  for (const match of content.matchAll(LINK_BLOCK_REGEX)) {
    place += content.slice(cursor, match.index).replace(/\s+/g, '').length;
    cursor = match.index + match[0].length;
    links.set(place, match[0].trim());
  }
  return links;
}

/** Count the badges which differ. The text of both versions is the same. */
function countLinkChanges(original: string, next: string): LinkChanges {
  const before = linksByPlace(original);
  const after = linksByPlace(next);
  const added = [...after.keys()].filter((place) => !before.has(place)).length;
  const removed = [...before.keys()].filter((place) => !after.has(place)).length;
  const updated = [...after].filter(
    ([place, link]) => before.has(place) && before.get(place) !== link
  ).length;
  // A page where only the white space at a badge differs is out of date too
  const onlySpace = next !== original && added + removed + updated === 0;
  return { added, removed, updated: onlySpace ? 1 : updated };
}

/**
 * Process a single markdown file.
 */
async function processMarkdownFile(
  filePath: string,
  mode: 'add' | 'check' | 'clean'
): Promise<ProcessResult> {
  const originalContent = readFileSync(filePath, 'utf-8');
  let content = originalContent;

  // First, remove all existing playground links
  const withoutLinks = content.replace(LINK_BLOCK_REGEX, '');
  const existingLinkCount = (content.match(LINK_BLOCK_REGEX) || []).length;

  if (mode === 'clean') {
    if (existingLinkCount > 0) {
      writeFileSync(filePath, withoutLinks);
    }
    return { file: filePath, added: 0, removed: existingLinkCount, updated: 0 };
  }

  // Work with content without existing links
  content = withoutLinks;
  const unlinkableFences = findUnlinkableFenceLines(content);
  const candidates = collectLinkCandidates(content, unlinkableFences);
  const linked = await insertPlaygroundLinks(content, candidates);
  const newContent = linked.content;

  // In check mode, only report the differences
  if (mode === 'add' && newContent !== originalContent) {
    writeFileSync(filePath, newContent);
  }

  return {
    file: filePath,
    ...countLinkChanges(originalContent, newContent),
    problems: linked.problems,
  };
}

/**
 * Recursively find all markdown files in a directory.
 */
function findMarkdownFiles(dir: string): string[] {
  const files: string[] = [];

  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      // Skip node_modules, dist, .git, etc.
      if (!['node_modules', 'dist', '.git', 'coverage', 'api-reference'].includes(entry)) {
        files.push(...findMarkdownFiles(fullPath));
      }
    } else if (entry.endsWith('.md')) {
      files.push(fullPath);
    }
  }

  return files;
}

/** Every markdown file the site publishes: docs/ minus excluded dirs, plus the root README. */
function collectDocFiles(rootDir: string): string[] {
  const docsDir = join(rootDir, 'docs');
  // The examples of the diagnostic codes page are wrong on purpose, and many need
  // more than the one file which a link can carry.
  const diagnosticsPage = join(docsDir, 'reference', 'diagnostics.md');
  const published = findMarkdownFiles(docsDir).filter((file) => {
    if (file === diagnosticsPage) return false;
    const [topLevel] = relative(docsDir, file).split(sep);
    return !EXCLUDED_DOC_DIRS.has(topLevel);
  });
  return [...published, join(rootDir, 'README.md')];
}

interface RunResult {
  /** Files which changed or have a problem. */
  results: ProcessResult[];
  /** Number of files which could not be processed. */
  failed: number;
}

/** Per-file changes, keeping files that ended up unchanged out of the report. */
async function processAll(files: string[], mode: 'add' | 'check' | 'clean'): Promise<RunResult> {
  const results: ProcessResult[] = [];
  let failed = 0;
  for (const file of files) {
    try {
      const result = await processMarkdownFile(file, mode);
      const changed = result.added > 0 || result.removed > 0 || result.updated > 0;
      if (changed || (result.problems?.length ?? 0) > 0) {
        results.push(result);
      }
    } catch (error) {
      console.error(`Error processing ${file}:`, error);
      failed++;
    }
  }
  return { results, failed };
}

function describeChanges(result: ProcessResult): string {
  const changes: string[] = [];
  if (result.added > 0) changes.push(`+${result.added} added`);
  if (result.removed > 0) changes.push(`-${result.removed} removed`);
  if (result.updated > 0) changes.push(`~${result.updated} updated`);
  return changes.length > 0 ? changes.join(', ') : 'no change';
}

/** Fences whose badge promise does not match what the compiler does. */
function reportProblems(results: ProcessResult[], rootDir: string): number {
  const flagged = results.filter((result) => (result.problems?.length ?? 0) > 0);
  if (flagged.length === 0) {
    return 0;
  }
  let count = 0;
  console.error('Badges which do not show what the page says:');
  for (const result of flagged) {
    for (const problem of result.problems ?? []) {
      console.error(`  ${relative(rootDir, result.file)}:${problem}`);
      count++;
    }
  }
  console.error(
    '\nAn error badge needs a snippet which fails, any other badge a result with all values.\n'
  );
  return count;
}

function reportResults(results: ProcessResult[], fileCount: number, rootDir: string): void {
  console.log('Changes:');
  for (const result of results) {
    console.log(`  ${relative(rootDir, result.file)}: ${describeChanges(result)}`);
  }

  const total = (key: 'added' | 'removed' | 'updated'): number =>
    results.reduce((sum, result) => sum + result[key], 0);

  console.log(`\nSummary:`);
  console.log(`  Files processed: ${fileCount}`);
  console.log(`  Files changed: ${results.length}`);
  for (const [key, label] of [
    ['added', 'Links added'],
    ['removed', 'Links removed'],
    ['updated', 'Links updated'],
  ] as const) {
    const count = total(key);
    if (count > 0) console.log(`  ${label}: ${count}`);
  }
  console.log();
}

/**
 * Main function.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const mode = args.includes('--check') ? 'check' : args.includes('--clean') ? 'clean' : 'add';
  const rootDir = process.cwd();

  console.log(`\n🎮 Playground Links - Mode: ${mode.toUpperCase()}\n`);

  const files = collectDocFiles(rootDir);
  const { results, failed } = await processAll(files, mode);
  const changed = results.filter(
    (result) => result.added > 0 || result.removed > 0 || result.updated > 0
  );

  if (changed.length > 0) {
    reportResults(changed, files.length, rootDir);
  }

  // A badge which does not keep its promise is wrong in every mode, so it fails the run even
  // when the committed links are otherwise up to date. So does a page which was not processed.
  const problems = reportProblems(results, rootDir);
  if (failed > 0) {
    console.error(`❌ Pages which could not be processed: ${failed}. See the errors above.\n`);
  }
  if (problems > 0 || failed > 0) {
    process.exit(1);
  }

  if (changed.length === 0) {
    console.log('✅ No changes needed.\n');
    return;
  }

  if (mode === 'check') {
    console.error('❌ Playground links are out of date. Run `pnpm playground:links` to update.\n');
    process.exit(1);
  }

  console.log('✅ Done!\n');
}

await main();
