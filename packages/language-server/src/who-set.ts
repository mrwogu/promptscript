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
import { isInside } from './project-place.js';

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

type WhoSetKnowledge = Pick<ProjectKnowledge, 'place' | 'outdated'>;

type Resolved = Pick<ResolvedAST, 'canonicalAst' | 'provenance' | 'origins' | 'errors'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The value of a path without list items. Nothing when dots in names give two ways to read it. */
function valueAt(ast: DeepReadonly<CanonicalProgram>, path: string): unknown {
  let value: unknown = Object.fromEntries(ast.blocks.map(({ name, content }) => [name, content]));
  let rest: string | undefined = path;
  while (rest !== undefined) {
    if (isNodeOfType(value, 'ObjectContent') || isNodeOfType(value, 'MixedContent')) {
      value = value.properties;
    }
    if (!isRecord(value)) return undefined;
    const left: string = rest;
    const [name, ...others] = Object.keys(value).filter(
      (key) => left === key || left.startsWith(`${key}.`)
    );
    if (name === undefined || others.length > 0) return undefined;
    value = value[name];
    rest = left === name ? undefined : left.slice(name.length + 1);
  }
  return value;
}

/** Whether a path has one value and not parts which can come from several places. */
function isPlain(ast: DeepReadonly<CanonicalProgram>, path: string): boolean {
  return ['string', 'number', 'boolean'].includes(typeof valueAt(ast, path));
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

/** A place for a person. Nothing for a file which is not surely one of the project or a repository. */
function nameOf(
  { file, line }: SourceLocation,
  { origins }: Resolved,
  { place: { workspace }, outdated }: WhoSetKnowledge
): string | undefined {
  if (outdated.has(file)) return undefined;
  const origin = origins?.of(file);
  if (origin === undefined) return undefined;
  const repository = origin.kind === 'local' ? undefined : origin.repository;
  if (!repository && !isInside(workspace, file)) return undefined;
  // The folder of a copy can have the address in its name
  const path = repository?.path ?? relative(workspace, file).split(sep).join('/');
  if (!PLAIN_PATH.test(path)) return undefined;
  return `\`${path}:${line}\`${repository ? ' of a repository (not verified)' : ''}`;
}

/** What one entry of the project tells about its fields in the open file, by their offset. */
function answersOf(file: string, result: Resolved, knowledge: WhoSetKnowledge) {
  const answers: { offset: number; path: string; answer?: Omit<WhoSet, keyof OffsetRange> }[] = [];
  for (const entry of result.provenance.entries) {
    const here = entry.history.filter(({ source }) => source.file === file);
    if (here.length === 0) continue;
    const places = isPlain(result.canonicalAst!, entry.path) ? placesOf(entry) : undefined;
    const names = places?.map((source) => nameOf(source, result, knowledge));
    const isKnown = names?.every((name) => name !== undefined);
    for (const offset of new Set(here.flatMap(({ source }) => source.offset ?? []))) {
      const isWinner = entry.source.file === file && entry.source.offset === offset;
      const answer = isKnown && {
        winner: isWinner ? undefined : names!.at(-1),
        replaced: isWinner ? names!.slice(0, -1).reverse() : [],
      };
      answers.push({ offset, path: entry.path, answer: answer || undefined });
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
    found.set(offset, said.add(JSON.stringify((isSame && answer) || null)));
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
  return `**Set here.** It replaces ${list}${more > 0 ? ` and ${more} more` : ''}.`;
}
