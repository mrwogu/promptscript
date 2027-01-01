import type {
  CanonicalProgram,
  DeepReadonly,
  ProvenanceEntry,
  SourceLocation,
} from '@promptscript/core';
import { isNodeOfType } from '@promptscript/core';
import { parseForEditor, type OffsetRange } from '@promptscript/parser';
import type { ResolvedAST } from '@promptscript/resolver';
import { relative, sep } from 'node:path';
import type { ProjectKnowledge } from './open-file-result.js';
import { isInCopy, isInside } from './repository-copy.js';

/** The most replaced places in one hover. */
const MAX_REPLACED = 5;

/** Letters, digits and what is usual in a path. A login of an address needs a colon. */
const PLAIN_PATH = /^[\p{L}\p{N}_@+. /-]+$/u;

/**
 * Who sets the value of a field of an open file. It has places only, never a value, since a value
 * can be a secret.
 */
export interface WhoSet extends OffsetRange {
  /** The place which wins. Nothing when it is this field */
  readonly winner?: string;
  /** The places which the winner replaced, the last one first */
  readonly replaced: readonly string[];
}

type WhoSetKnowledge = Pick<ProjectKnowledge, 'place' | 'outdated' | 'cacheDir'>;

interface FileName {
  readonly path: string;
  readonly note: string;
}

type Resolved = Pick<ResolvedAST, 'canonicalAst' | 'provenance' | 'origins' | 'errors'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The fields of a value, or nothing for a text, a list and a plain value. */
function fieldsIn(value: unknown): Record<string, unknown> | undefined {
  const isContent = isNodeOfType(value, 'ObjectContent') || isNodeOfType(value, 'MixedContent');
  const fields = isContent ? value.properties : value;
  return isRecord(fields) ? fields : undefined;
}

/**
 * The paths with one value, and not with parts which can come from several places. A path which can
 * be read in two ways, because names can have dots, is left out. It is made once for all fields,
 * since a search for each one would take too long in a large file.
 */
function plainPaths(ast: DeepReadonly<CanonicalProgram>): Set<string> {
  const counts = new Map<string, number>();
  const plain = new Set<string>();
  const queue = ast.blocks.map(({ name, content }): [string, unknown] => [name, content]);
  // The list grows while it is read
  for (const [path, value] of queue) {
    counts.set(path, (counts.get(path) ?? 0) + 1);
    if (['string', 'number', 'boolean'].includes(typeof value)) plain.add(path);
    for (const [name, field] of Object.entries(fieldsIn(value) ?? {})) {
      queue.push([`${path}.${name}`, field]);
    }
  }
  return new Set([...plain].filter((path) => counts.get(path) === 1));
}

/** The places which gave the value, in order. Nothing when the trace does not tell them surely. */
function placesOf({ history, source }: ProvenanceEntry): SourceLocation[] | undefined {
  if (history.some(({ operation }) => operation === 'compose' || operation === 'generated')) {
    return undefined;
  }
  const places = new Map<string, SourceLocation>();
  for (const step of history) {
    // The statement which brings a file sets no value
    if (step.operation === 'use' || step.operation === 'inherit') continue;
    const key = keyOf(step.source);
    // A place can count again later, so it moves to the end
    places.delete(key);
    places.set(key, step.source);
  }
  return [...places.keys()].at(-1) === keyOf(source) ? [...places.values()] : undefined;
}

function keyOf({ file, line, column }: SourceLocation): string {
  return JSON.stringify([file, line, column]);
}

/** The name of a file for a person. Nothing when it is not surely one of the project or a repository. */
function nameOf(
  file: string,
  { origins }: Resolved,
  { place: { workspace }, outdated, cacheDir }: WhoSetKnowledge
): FileName | undefined {
  if (outdated.has(file)) return undefined;
  const origin = origins?.of(file);
  if (origin === undefined) return undefined;
  const repository = origin.kind === 'local' ? undefined : origin.repository;
  if (!repository && (!isInside(workspace, file) || isInCopy(file, cacheDir))) return undefined;
  // The folder of a copy can have the address in its name
  const path = repository?.path ?? relative(workspace, file).split(sep).join('/');
  if (!PLAIN_PATH.test(path)) return undefined;
  return { path, note: repository ? ' of a repository (not verified)' : '' };
}

/** The names when there is one for each place. */
function allOrNothing(names: (string | undefined)[] | undefined): string[] | undefined {
  return names?.every((name) => name !== undefined) ? names : undefined;
}

/** What one entry of the project tells about its fields in the open file, by their offset. */
function answersOf(file: string, result: Resolved, knowledge: WhoSetKnowledge) {
  const answers: { offset: number; path: string; answer?: Omit<WhoSet, keyof OffsetRange> }[] = [];
  const plain = plainPaths(result.canonicalAst!);
  const files = new Map<string, FileName | undefined>();
  const placeName = ({ file: from, line }: SourceLocation): string | undefined => {
    if (!files.has(from)) files.set(from, nameOf(from, result, knowledge));
    const name = files.get(from);
    return name && `\`${name.path}:${line}\`${name.note}`;
  };
  for (const entry of result.provenance.entries) {
    const here = entry.history.filter(({ source }) => source.file === file);
    if (here.length === 0) continue;
    const places = plain.has(entry.path) ? placesOf(entry) : undefined;
    const known = allOrNothing(places?.map(placeName));
    // A place in an open file always has an offset
    for (const offset of new Set(here.map(({ source }) => source.offset!))) {
      const isWinner = entry.source.file === file && entry.source.offset === offset;
      const answer = known && {
        winner: isWinner ? undefined : known.at(-1),
        replaced: isWinner ? known.slice(0, -1).reverse() : [],
      };
      answers.push({ offset, path: entry.path, answer });
    }
  }
  return answers;
}

/**
 * The fields of an open file whose value is replaced by another place, or replaces one. A field is
 * left out when it is not sure: when the project has errors, when the value is merged of parts, or
 * when the entries of the project do not agree.
 */
export function whoSet(
  file: string,
  text: string,
  results: readonly Resolved[],
  knowledge: WhoSetKnowledge
): WhoSet[] {
  if (results.some(({ errors, canonicalAst }) => errors.length > 0 || !canonicalAst)) return [];
  const { ranges } = parseForEditor(text);
  const found = new Map<number, Set<string>>();
  for (const { offset, path, answer } of results.flatMap((result) =>
    answersOf(file, result, knowledge)
  )) {
    const name = ranges.get(offset)?.name;
    if (!name) continue;
    const written = text.slice(name.start, name.end).replace(/^(["'])(.*)\1$/, '$2');
    // The field of the path has to be the one at this place
    const isSame = path.endsWith(`.${written}`);
    const said = found.get(offset) ?? new Set<string>();
    found.set(offset, said.add(JSON.stringify(isSame && answer ? answer : null)));
  }
  return [...found].flatMap(([offset, said]) => {
    const [first] = said;
    const answer = JSON.parse(first!) as Omit<WhoSet, keyof OffsetRange> | null;
    if (said.size > 1 || !answer || (!answer.winner && answer.replaced.length === 0)) return [];
    const { start, end } = ranges.get(offset)!.name!;
    return [{ start, end, ...answer }];
  });
}

/** The text of the hover, as Markdown. */
export function whoSetText({ winner, replaced }: WhoSet): string {
  if (winner) return `**Not used here.** The value comes from ${winner}.`;
  const more = replaced.length - MAX_REPLACED;
  const list = replaced.slice(0, MAX_REPLACED).join(', ');
  const rest = more > 0 ? ` and ${more} more` : '';
  return `**Set here.** It replaces ${list}${rest}.`;
}
