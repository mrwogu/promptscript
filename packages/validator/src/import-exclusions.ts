import {
  type EqualSkillCopies,
  TEXT_PARTS,
  textPartSpans,
  textPieces,
  type Lockfile,
  type SourceLocation,
  type TextPart,
  type TextPiece,
  type ValidationExclude,
} from '@promptscript/core';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { ImportRoot, ValidatorConfig } from './types.js';

/**
 * Normalize an import source to its lockfile key form.
 *
 * Strips transport details so `https://github.com/org/repo.git`,
 * `git@github.com:org/repo`, and `github.com/org/repo` all compare equal.
 * Mirrors the normalization the compiler applies to lockfile dependency keys.
 * Implemented with plain string operations so adversarial import strings
 * cannot trigger regex backtracking (CodeQL js/polynomial-redos, Sonar S8786).
 *
 * @internal
 */
export function normalizeImportKey(value: string): string {
  let result = value;

  // Strip the transport scheme, case-insensitively.
  const lower = result.toLowerCase();
  const ssh = lower.startsWith('ssh://');
  for (const scheme of ['https://', 'http://', 'git://', 'ssh://']) {
    if (lower.startsWith(scheme)) {
      result = result.slice(scheme.length);
      break;
    }
  }

  // Rewrite git@host:path to host/path. After `ssh://` a colon starts a port.
  if (result.startsWith('git@')) {
    const separator = ssh ? -1 : result.indexOf(':');
    if (separator > 4) {
      result = `${result.slice(4, separator)}/${result.slice(separator + 1)}`;
    } else {
      result = result.slice(4);
    }
  }

  // Drop the first .git marker that precedes a path segment or ends the key.
  const marker = result.indexOf('.git/');
  if (marker !== -1) {
    result = `${result.slice(0, marker)}/${result.slice(marker + 5)}`;
  } else if (result.endsWith('.git')) {
    result = result.slice(0, -4);
  }

  // Trim trailing slashes.
  let end = result.length;
  while (end > 0 && result[end - 1] === '/') {
    end--;
  }
  return result.slice(0, end);
}

function isPathInside(root: string, candidate: string): boolean {
  const relation = relative(resolve(root), resolve(candidate));
  return (
    relation === '' ||
    (relation !== '..' && !relation.startsWith(`..${sep}`) && !isAbsolute(relation))
  );
}

/**
 * Find the deepest import root containing a file.
 *
 * Roots can overlap when one repository is reachable through several roots
 * (registry cache, vendor directory, configured reference roots); the root
 * with the longest import key wins so a nested root beats its parent.
 */
function findDeepestImportRoot(roots: readonly ImportRoot[], file: string): ImportRoot | undefined {
  let best: ImportRoot | undefined;
  let bestKey = '';
  for (const root of roots) {
    if (!isPathInside(root.path, file)) continue;
    const key = normalizeImportKey(root.import);
    if (best === undefined || key.length > bestKey.length) {
      best = root;
      bestKey = key;
    }
  }
  return best;
}

/**
 * Collect every exclude covering a file within one import root.
 *
 * An exclude declared with a sub-path (e.g. `github.com/org/repo/skills/foo`)
 * covers that directory or the implicit `.prs` file resolved for the path.
 * Entries may overlap or repeat, so all covering entries are returned and the
 * caller unions their rules.
 */
function findCoveringExcludes(
  root: ImportRoot,
  excludes: readonly ValidationExclude[],
  file: string
): readonly ValidationExclude[] {
  const rootImport = normalizeImportKey(root.import);
  const relation = relative(resolve(root.path), resolve(file)).replaceAll('\\', '/');
  const covering: ValidationExclude[] = [];
  for (const exclude of excludes) {
    const excludeImport = normalizeImportKey(exclude.import);
    if (excludeImport === rootImport) {
      covering.push(exclude);
      continue;
    }
    if (!excludeImport.startsWith(`${rootImport}/`)) {
      continue;
    }
    const subPath = excludeImport.slice(rootImport.length + 1);
    if (
      relation === subPath ||
      relation === `${subPath}.prs` ||
      relation.startsWith(`${subPath}/`)
    ) {
      covering.push(exclude);
    }
  }
  return covering;
}

/**
 * Collect the excludes covering a source location, if any.
 *
 * The location must sit inside an import root (registry cache, vendored
 * repository, or configured reference root) reported by the compiler, so
 * local project content is never excluded.
 */
function findCoveringExcludesForLocation(
  loc: SourceLocation | undefined,
  config: ValidatorConfig
): { root: ImportRoot; excludes: readonly ValidationExclude[] } | undefined {
  if (!loc) return undefined;
  const configuredExcludes: unknown = config.excludes;
  const excludes = Array.isArray(configuredExcludes)
    ? configuredExcludes.filter(isValidationExcludeLike)
    : [];
  const roots = config.importRoots;
  if (excludes.length === 0 || !roots || roots.length === 0) {
    return undefined;
  }
  const root = findDeepestImportRoot(roots, loc.file);
  if (!root) return undefined;
  const covering = findCoveringExcludes(root, excludes, loc.file);
  return covering.length > 0 ? { root, excludes: covering } : undefined;
}

/**
 * Check whether a rule is excluded for the given source location.
 *
 * Exclusion is consumer-declared (promptscript.yaml `validation.excludes`)
 * and only ever applies to imported content, never to local project files.
 *
 * Every covering exclude entry is evaluated, so overlapping or repeated
 * entries union their rules. An entry only suppresses findings while its
 * recorded commit matches the commit the lockfile pins for the import;
 * with a missing or stale commit the findings reappear (PS040 reports the
 * mismatch separately). `--ignore-hashes` skips the binding check.
 *
 * @internal
 */
export function isRuleExcludedForLocation(
  rule: { name: string; id: string },
  loc: SourceLocation | undefined,
  config: ValidatorConfig
): boolean {
  const match = findCoveringExcludesForLocation(loc, config);
  if (!match) return false;
  return match.excludes.some(
    (exclude) =>
      (config.ignoreHashes ||
        (typeof exclude.commit === 'string' && exclude.commit === match.root.commit)) &&
      exclude.rules.some((excluded) => excluded === rule.name || excluded === rule.id)
  );
}

/**
 * For the match of a rule from `start` to `end` of a text, the position to report it at, or
 * `undefined` when every part which holds the match is covered by an exclude.
 *
 * @internal
 */
export type MatchFilter = (start: number, end: number) => number | undefined;

/**
 * The filter of a text which no exclude covers: every match is reported where it starts.
 *
 * @internal
 */
export const EVERY_MATCH: MatchFilter = (start) => start;

/**
 * Which matches of a text a rule reports, or `undefined` when excludes cover all of it.
 *
 * @internal
 */
export function reportableMatches(
  rule: { name: string; id: string },
  text: string,
  loc: SourceLocation,
  config: ValidatorConfig,
  copies?: readonly EqualSkillCopies[]
): MatchFilter | undefined {
  return uncoveredMatches(text, loc, (at) => isRuleExcludedForLocation(rule, at, config), copies);
}

/**
 * The places of the definitions which are equal to the one that holds a location. A file which
 * no record lists holds no text of an equal definition, so only its own excludes apply.
 */
function otherPlaces(
  loc: SourceLocation,
  copies: readonly EqualSkillCopies[] = []
): SourceLocation[] {
  return copies.filter((group) => group.files.includes(loc.file)).flatMap((group) => group.places);
}

/**
 * Where to report a match: at `loc`, or, when its file is covered, at an equal definition
 * which is not.
 *
 * @internal
 */
export function openPlace(
  loc: SourceLocation,
  isCovered: (at: SourceLocation) => boolean,
  copies: readonly EqualSkillCopies[] | undefined
): SourceLocation {
  if (!isCovered(loc)) return loc;
  return otherPlaces(loc, copies).find((place) => !isCovered(place)) ?? loc;
}

/**
 * `openPlace` for the excludes of a rule.
 *
 * @internal
 */
export function reportedPlace(
  rule: { name: string; id: string },
  loc: SourceLocation,
  config: ValidatorConfig,
  copies: readonly EqualSkillCopies[] | undefined
): SourceLocation {
  return openPlace(loc, (at) => isRuleExcludedForLocation(rule, at, config), copies);
}

/**
 * Which matches of a text are outside the files which `isCovered` names, or `undefined` when
 * all of the text is in them. A text of an equal definition is in them only when every file
 * which defines it is.
 *
 * Each part of a joined text is checked against its own file. A location in a file which has
 * no part holds text of another file, so such a part is covered only when both files are.
 * Text which no part holds belongs to the file of the location.
 *
 * @internal
 */
export function uncoveredMatches(
  text: string,
  loc: SourceLocation,
  isInFiles: (at: SourceLocation) => boolean,
  copies?: readonly EqualSkillCopies[]
): MatchFilter | undefined {
  const isCovered = (at: SourceLocation): boolean =>
    isInFiles(at) && otherPlaces(at, copies).every(isInFiles);
  const excluded = isCovered(loc);
  const parts = loc[TEXT_PARTS];
  if (!parts) return excluded ? undefined : EVERY_MATCH;

  const held = !parts.some((part) => part.loc.file === loc.file);
  const isPieceCovered = (at: SourceLocation): boolean => isCovered(at) && (!held || excluded);
  // The ranges of copies are certain only while the text is made of the parts alone
  const spans = [...textPartSpans(parts, text)];
  let isCertain =
    parts.some((part) => part.copies) &&
    spans.length === parts.filter((part) => part.text.trim() !== '').length;
  const pieces: { start: number; end: number; inner: CheckedPiece[] }[] = [];
  for (const { part, from, start, end } of spans) {
    isCertain &&= text.slice(from, start).trim() === '';
    const inner = part.copies
      ? copyPieces(part, start, end, (at) => isCertain && isCovered(at))
      : placedPieces(part, start, end).map((piece) => ({
          ...piece,
          covered: isPieceCovered(piece.loc),
        }));
    pieces.push({ start, end, inner });
  }
  const all = pieces.flatMap((span) => span.inner);
  const uncovered = all.filter((piece) => !piece.covered);
  if (!excluded && uncovered.length === all.length) return EVERY_MATCH;
  if (excluded && uncovered.length === 0) return undefined;

  return filterRanges(text, reportableRanges(text, pieces, uncovered, excluded), excluded);
}

interface CheckedPiece extends TextRange {
  covered: boolean;
}

/**
 * The pieces of a part which repeats values held elsewhere, such as the frontmatter of a skill.
 * A repeated value is covered when the place which holds it is, because it is checked there. All
 * other text of such a part, such as the name of a new field, is not covered.
 */
function copyPieces(
  part: TextPart,
  start: number,
  end: number,
  isCovered: (at: SourceLocation) => boolean
): CheckedPiece[] {
  const shift = start - (part.text.length - part.text.trimStart().length);
  const pieces: CheckedPiece[] = [];
  let position = start;
  for (const copy of part.copies ?? []) {
    if (!isCovered(copy.loc)) continue;
    const from = copy.at + shift;
    const to = from + copy.length;
    pieces.push(
      { start: position, end: from, covered: false },
      { start: from, end: to, covered: true }
    );
    position = to;
  }
  pieces.push({ start: position, end, covered: false });
  return pieces.filter((piece) => piece.start < piece.end);
}

/** The pieces of a part, at their positions in the joined text where it stands. */
function placedPieces(part: TextPart, start: number, end: number): TextPiece[] {
  // A part with no location of its own for a replacement is one piece
  const pieces = hasPlacedText(part)
    ? textPieces(part)
    : [{ start: 0, end: part.text.length, loc: part.loc }];
  const shift = start - (part.text.length - part.text.trimStart().length);
  return pieces
    .map((piece) => ({
      start: Math.max(piece.start + shift, start),
      end: Math.min(piece.end + shift, end),
      loc: piece.loc,
    }))
    .filter((piece) => piece.start < piece.end);
}

function hasPlacedText(part: TextPart): boolean {
  if (!part.from) return false;
  return part.from.edits.some((edit) => edit.loc ?? edit.value) || hasPlacedText(part.from.part);
}

interface TextRange {
  start: number;
  end: number;
}

/**
 * The ranges of a joined text which are not covered, in order: the uncovered pieces, and
 * the text which no part holds.
 */
function reportableRanges(
  text: string,
  spans: readonly TextRange[],
  uncovered: readonly TextRange[],
  excluded: boolean
): TextRange[] {
  const ranges: TextRange[] = [...uncovered];
  if (!excluded) {
    let from = 0;
    for (const span of [...spans, { start: text.length, end: text.length }]) {
      ranges.push({ start: from, end: span.start });
      from = span.end;
    }
  }
  return ranges
    .filter((range) => text.slice(range.start, range.end).trim() !== '')
    .sort((first, second) => first.start - second.start);
}

/** Where the first character other than white space is, from `start` and before `end`. */
function firstNonSpace(text: string, start: number, end: number): number | undefined {
  const last = Math.min(end, text.length);
  for (let index = start; index < last; index++) {
    if (/\S/.test(text.charAt(index))) return index;
  }
  return undefined;
}

/** The index of the first range which ends after `position`. */
function firstRangeAfter(ranges: readonly TextRange[], position: number): number {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (ranges[middle]!.end <= position) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** A filter which reports a match at its first character in a reportable range. */
function filterRanges(text: string, ranges: readonly TextRange[], excluded: boolean): MatchFilter {
  return (start, end) => {
    const to = Math.max(end, start + 1);
    for (let index = firstRangeAfter(ranges, start); index < ranges.length; index++) {
      const range = ranges[index]!;
      if (range.start >= to) break;
      const found = firstNonSpace(text, Math.max(start, range.start), Math.min(to, range.end));
      if (found !== undefined) return found;
    }
    // A match of white space only belongs to the location of the whole text
    return !excluded && firstNonSpace(text, start, to) === undefined ? start : undefined;
  };
}

/**
 * Lockfile dependency resolved for an exclude's import source.
 *
 * @internal
 */
export interface ResolvedImportDependency {
  /** Lockfile dependency key the exclude bound to */
  key: string;
  /** Commit SHA pinned for the dependency */
  commit: string;
}

/**
 * Every lockfile entry that an exclude's import source names. One repository has
 * several when its URL is written in several ways, each with its own pin.
 *
 * Exact normalized matches first; otherwise the longest lockfile key that is a
 * path prefix, so an exclude declared with a sub-path (`org/repo/skills/foo`)
 * still binds to its repository pin (`org/repo`).
 *
 * @internal
 */
export function findLockfileDependencies(
  importSource: string,
  lockfile: Lockfile
): ResolvedImportDependency[] {
  const normalized = normalizeImportKey(importSource);
  const entries = Object.entries(lockfile.dependencies).map(
    ([key, dependency]) => [key, normalizeImportKey(key), dependency.commit] as const
  );
  let matches = entries.filter(([, name]) => name === normalized);
  if (matches.length === 0) {
    const prefixes = entries.filter(([, name]) => normalized.startsWith(`${name}/`));
    const longest = Math.max(0, ...prefixes.map(([, name]) => name.length));
    matches = prefixes.filter(([, name]) => name.length === longest);
  }
  return matches.map(([key, , commit]) => ({ key, commit }));
}

/**
 * The first of `findLockfileDependencies`.
 *
 * @internal
 */
export function findLockfileDependency(
  importSource: string,
  lockfile: Lockfile
): ResolvedImportDependency | undefined {
  return findLockfileDependencies(importSource, lockfile)[0];
}

/**
 * Runtime guard for exclude entries.
 *
 * The YAML config is cast to `PromptScriptConfig` without shape validation,
 * so entries must be narrowed before use.
 */
export function isValidationExcludeLike(value: unknown): value is ValidationExclude {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  if (typeof record['import'] !== 'string') return false;
  if (record['commit'] !== undefined && typeof record['commit'] !== 'string') return false;
  return (
    Array.isArray(record['rules']) && record['rules'].every((rule) => typeof rule === 'string')
  );
}
