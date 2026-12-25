import { isMap, isNode, isScalar, parseDocument, Scalar, visit } from 'yaml';
import { BOUND_NAMES_KEY } from '@promptscript/core';
import type { TextEdit, TextPart, Value } from '@promptscript/core';

/** Fields which name the skill, its parameters or its files. They are no text. */
export const FIXED_FIELDS: ReadonlySet<unknown> = new Set([
  'name',
  'params',
  'references',
  'scripts',
]);

/** Text which YAML reads as the same string without quotes, also inside `[]` and `{}`. */
const PLAIN_TEXT = /^[A-Za-z](?:[\w ./()+-]*[\w./()+-])?$/;
const YAML_WORD = /^(?:true|false|null|yes|no|on|off|y|n)$/i;

function toYamlString(text: string, wasPlain: boolean): string {
  const isPlain = wasPlain && PLAIN_TEXT.test(text) && !YAML_WORD.test(text);
  return isPlain ? text : JSON.stringify(text);
}

/** The comment after the `|` or `>` of a block text, and its last line end. */
function blockTextRest(source: string): string {
  if (!/^[|>]/.test(source)) return '';
  const [header = ''] = source.split(/\r?\n/, 1);
  const comment = header.indexOf(' #');
  const lineEnd = /\r?\n$/.exec(source)?.[0] ?? '';
  return (comment < 0 ? '' : header.slice(comment)) + lineEnd;
}

/** The part of a text from `start` to `end`. */
export function slicePart(part: TextPart, start: number, end = part.text.length): TextPart {
  const text = part.text.slice(start, end);
  if (part.from) {
    // The lines of a filled text are found through the text it was made of
    const edits = [{ at: 0, length: 0, sourceLength: start }];
    return { text, loc: part.loc, from: { part, edits } };
  }
  const lines = part.text.slice(0, start).split('\n');
  const line = part.loc.line + lines.length - 1;
  return { text, loc: { file: part.loc.file, line, column: lines.at(-1)!.length + 1 } };
}

/**
 * The part of a description written as a double quoted string, so that each
 * character of it keeps its own line and column.
 */
export function quotedPart(description: TextPart, quoted: string): TextPart {
  // The opening quote, then every character which needs an escape
  const edits = [{ at: 0, length: 1, sourceLength: 0 }];
  let at = 1;
  for (const character of description.text) {
    const written = JSON.stringify(character).slice(1, -1);
    if (written !== character) {
      edits.push({ at, length: written.length, sourceLength: character.length });
    }
    at += written.length;
  }
  return { text: quoted, loc: description.loc, from: { part: description, edits } };
}

/** The text of a scalar in raw frontmatter, at its place when the file writes it like this. */
function scalarPart(raw: TextPart, value: string, start: number, end: number): TextPart {
  const at = raw.text.indexOf(value, start);
  if (at >= 0 && at + value.length <= end) return slicePart(raw, at, at + value.length);
  return { text: value, loc: slicePart(raw, start).loc, reshaped: true };
}

/**
 * Fill the text values of raw YAML frontmatter. The rest of the text stays as it
 * is. A value which YAML would read in another way is written in quotes. The
 * result knows where the filled values were, and where their arguments are written.
 */
export function fillFrontmatter(raw: TextPart, fill: (part: TextPart) => TextPart): TextPart {
  const rawFrontmatter = raw.text;
  if (!rawFrontmatter.includes('{{')) return raw;
  // The raw text was already parsed as a valid SKILL.md frontmatter mapping.
  const document = parseDocument(rawFrontmatter);
  const fields = isMap(document.contents) ? document.contents.items : [];
  const edits: TextEdit[] = [];
  let filled = '';
  let position = 0;
  for (const field of fields) {
    if (isScalar(field.key) && FIXED_FIELDS.has(field.key.value)) continue;
    if (!isNode(field.value)) continue;
    // The visitor does not take a pair, and the key of the field is no text.
    visit(field.value, {
      Scalar(key, node) {
        if (key === 'key' || typeof node.value !== 'string' || !node.range) return;
        const [start, end] = node.range;
        const part = fill(scalarPart(raw, node.value, start, end));
        if (part.text === node.value) return;
        const source = rawFrontmatter.slice(start, end);
        filled += rawFrontmatter.slice(position, start);
        const text = toYamlString(part.text, node.type === Scalar.PLAIN);
        const value = text === part.text ? part : quotedPart(part, text);
        const rest = blockTextRest(source);
        edits.push({ at: filled.length, length: text.length, sourceLength: end - start, value });
        filled += text;
        if (rest) edits.push({ at: filled.length, length: rest.length, sourceLength: 0 });
        filled += rest;
        position = end;
      },
    });
  }
  if (edits.length === 0) return raw;
  const text = filled + rawFrontmatter.slice(position);
  return { text, loc: raw.loc, from: { part: raw, edits } };
}

/** Fill every text in a parsed value of the frontmatter. */
export function fillTexts(value: unknown, fill: (text: string) => string): Value {
  let filled = value as Value;
  if (typeof value === 'string') {
    filled = fill(value);
  } else if (Array.isArray(value)) {
    filled = value.map((item) => fillTexts(item, fill));
  } else if (typeof value === 'object' && value !== null) {
    filled = Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, fillTexts(item, fill)])
    );
  }
  return filled;
}

/** Replaces a name with the parameter of the files through which a skill came. */
export function boundNamesReplacer(
  skill: Record<string, Value>
): (match: string, name: string) => string {
  const pairs = (skill[BOUND_NAMES_KEY] ?? []) as [string, string][];
  // The file which was bound first gives the value.
  const values = new Map([...pairs].reverse());
  return (match, name) => values.get(name) ?? match;
}
