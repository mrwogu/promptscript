import { limitedPhases, onlyForTargets } from './only-for.js';
import { equalCopies, type EqualSkillCopies } from './equal-skills.js';
import type {
  Block,
  BlockContent,
  BlockBody,
  ComposedPhase,
  FieldEntry,
  MixedContent,
  ObjectContent,
  ObjectFieldNode,
  SkillContractField,
  SourceLocation,
  TextPart,
  Value,
  ValueNode,
} from './types/index.js';
import { TEXT_PARTS } from './types/source.js';
import { authoredFields, isNodeOfType } from './utils/content-nodes.js';
import { entriesFirst, plainValue, valueText } from './utils/plain-value.js';
import { replacedText, textParts } from './utils/source-location.js';
import { textField, textList } from './utils/text-field.js';
import { skillTools } from './utils/tool-list.js';

/** The resolved content needed to render one composed skill phase. */
export interface SkillPhaseContent {
  /** One-based phase position in the composed skill. */
  phaseNumber: number;
  /** Phase display name, including any authored alias. */
  name: string;
  /** Context blocks in their resolved display order. */
  contextBlocks: { blockType: string; text: string }[];
  /** Instructions appended after the context blocks, when present. */
  skillContent?: string;
}

function toSlashes(path: string): string {
  return path.replaceAll('\\', '/');
}

/**
 * Build the portable label used in a `composed-from` marker.
 *
 * The label is the source path relative to the project root, with `/`
 * separators. When the source is outside the root, or no root is given,
 * only the file name is returned. An empty root means the virtual root,
 * where Windows drive paths also fall back to the file name.
 * Absolute paths and `..` segments are never returned.
 */
export function getSkillPhaseSourceLabel(source: string, projectRoot?: string): string {
  const normalizedSource = toSlashes(source);
  let sourceEnd = normalizedSource.length;
  while (sourceEnd > 0 && normalizedSource[sourceEnd - 1] === '/') {
    sourceEnd -= 1;
  }
  const trimmedSource = normalizedSource.slice(0, sourceEnd);
  const fileName = trimmedSource.slice(trimmedSource.lastIndexOf('/') + 1) || source;
  if (projectRoot === undefined) {
    return fileName;
  }
  // Virtual file systems have no leading slash, so compare without it.
  const relativeSource = normalizedSource.replace(/^\/+/, '');
  const root = toSlashes(projectRoot)
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .join('/');
  const prefix = root === '' ? '' : `${root}/`;
  // A drive path at the virtual root is absolute, never project relative.
  if (root === '' && /^[A-Za-z]:/.test(relativeSource)) {
    return fileName;
  }
  if (!relativeSource.startsWith(prefix)) {
    return fileName;
  }
  const parts = relativeSource
    .slice(prefix.length)
    .split('/')
    .filter((part) => part.length > 0 && part !== '.');
  return parts.length === 0 || parts.includes('..') ? fileName : parts.join('/');
}

const PHASE_TITLE = '## Phase ';

function phaseTitle({
  phaseNumber,
  name,
}: Pick<SkillPhaseContent, 'phaseNumber' | 'name'>): string {
  return `${PHASE_TITLE}${phaseNumber}: ${name}`;
}

/**
 * Whether the parts are those of a text which `composedLocation` made.
 *
 * @internal
 */
export function hasPhaseParts(parts: readonly TextPart[]): boolean {
  return parts.some(({ text, reshaped }) => reshaped === true && text.startsWith(PHASE_TITLE));
}

function phaseHeading(name: string): string {
  return `### ${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/**
 * Render a composed skill phase with a portable source marker.
 * Callers build the label with `getSkillPhaseSourceLabel`, so the marker never
 * holds an absolute path. Full source paths remain in the resolver's
 * provenance metadata.
 */
export function buildSkillPhaseSection(phase: SkillPhaseContent, sourceLabel: string): string {
  const lines = [phaseTitle(phase), `<!-- composed-from: ${sourceLabel} -->`];
  for (const context of phase.contextBlocks) {
    lines.push('', phaseHeading(context.blockType), context.text);
  }
  if (phase.skillContent) {
    lines.push('', phaseHeading('instructions'), phase.skillContent);
  }
  return lines.join('\n');
}

/**
 * The fields of a skill which a composition merges.
 *
 * @internal Shared by the resolvers.
 */
export interface SkillPhaseFields {
  description?: string;
  content?: string;
  allowedTools: string[];
  references: string[];
  requires: string[];
  inputs?: Record<string, Value>;
  outputs?: Record<string, Value>;
  /** The targets which get the skill. Undefined means every target. */
  onlyFor?: string[];
  /** The phases of the skill itself which have an `onlyFor` list, or a phase with one. */
  phases?: ComposedPhase[];
  /** The equal definitions which the skill keeps. */
  equalDefinitions?: EqualSkillCopies[];
}

/** The text of a field with its own white space. */
function ownText(value: Value | undefined): string | undefined {
  if (isNodeOfType(value, 'TextContent')) return value.value;
  return typeof value === 'string' ? value : undefined;
}

/**
 * Read the fields of a skill for a composition.
 *
 * @internal Shared by the resolvers.
 */
export function skillPhaseFields(skill: Readonly<Record<string, Value>>): SkillPhaseFields {
  const phases = limitedPhases(skill);
  return {
    description: textField(skill['description']),
    content: ownText(skill['content']),
    allowedTools: skillTools(skill['allowedTools']) ?? [],
    references: textList(skill['references']),
    requires: textList(skill['requires']),
    inputs: authoredFields(skill['inputs']),
    outputs: authoredFields(skill['outputs']),
    onlyFor: onlyForTargets(skill),
    ...(phases.length > 0 && { phases }),
    ...(equalCopies(skill).length > 0 && {
      equalDefinitions: equalCopies(skill),
    }),
  };
}

/**
 * The inputs or outputs of a phase as contract fields. A value without fields is left out.
 *
 * @internal Shared by the resolvers.
 */
export function phaseContract(fields: Record<string, Value>): Record<string, SkillContractField> {
  const contract: Record<string, SkillContractField> = {};
  for (const [name, value] of Object.entries(fields)) {
    const field = authoredFields(value);
    if (field) {
      contract[name] = {
        description: textField(field['description']) ?? '',
        type: (textField(field['type']) ?? 'string') as SkillContractField['type'],
      };
    }
  }
  return contract;
}

/** The fields of a block, with its dash entries as the field `items`. */
function printedFields({
  properties,
  listItems = [],
}: ObjectContent | MixedContent): Record<string, Value> {
  if (listItems.length === 0) return properties;
  return { ...properties, items: entriesFirst(listItems, properties['items']) };
}

const LINE_BREAK = /[\r\n]/;

/** A list or a map as one line, or undefined when a text or a name in it has a line break. */
function joinedText(value: Value): string | undefined {
  if (value === null) return '';
  if (typeof value !== 'object') {
    const text = String(value);
    return LINE_BREAK.test(text) ? undefined : text;
  }
  const texts = Array.isArray(value)
    ? value.map(joinedText)
    : Object.entries(value as Record<string, Value>).map(([name, field]) => {
        const text = joinedText(field);
        return text === undefined || LINE_BREAK.test(name) ? undefined : `${name}: ${text}`;
      });
  return texts.includes(undefined) ? undefined : texts.join(', ');
}

/**
 * A list or a map as the formatters print it: `a, b` and `name: a, other: b`. More than one line
 * cannot stand there, so a value with a line break is JSON.
 */
function printedValue(value: Value): string {
  const text = value === null ? undefined : joinedText(plainValue(value));
  return text ?? valueText(value);
}

/** The name of a field. One with a line break is JSON, so the field stays one line. */
function printedName(name: string): string {
  return LINE_BREAK.test(name) ? JSON.stringify(name) : name;
}

/** The next line of an entry. */
const ENTRY_LINE = '\n  ';

/** An entry of a list. The lines below the first one are indented, so they stay in the entry. */
function printedEntry(value: Value): string {
  // The indent of the first line can make a code block, and `plainValue` trims a text block
  const plain = ownText(value) ?? plainValue(value);
  if (plain === null || isEmpty(plain)) return '';
  return typeof plain === 'string' ? plain.replaceAll('\n', ENTRY_LINE) : printedValue(value);
}

/** Whether a field is the dash entries of a block, which are printed without a name. */
function isEntries(name: string, value: Value): value is Value[] {
  return name === 'items' && Array.isArray(value);
}

/** A list or a map without anything in it, which has no line. */
function isEmpty(value: Value): boolean {
  const plain = plainValue(value);
  return typeof plain === 'object' && plain !== null && Object.keys(plain).length === 0;
}

/**
 * The content of a block as text for a composed phase: its text, then a line for each dash entry
 * and each field, in the form which the formatters use. Undefined for an empty block.
 *
 * @internal Shared by the resolvers.
 */
export function blockContentText(content: BlockContent): string | undefined {
  if (content.type === 'TextContent') return content.value;
  // An entry without a text has no line
  const entries = (values: readonly Value[]): string[] =>
    values
      .map(printedEntry)
      .filter((text) => text.trim() !== '')
      .map((text) => `- ${text}`);
  if (content.type === 'ArrayContent') return entries(content.elements).join('\n') || undefined;
  const list = Object.entries(printedFields(content))
    .flatMap(([name, value]) => {
      if (isEntries(name, value)) return entries(value);
      if (isEmpty(value)) return [];
      return [`- ${printedName(name)}: ${ownText(value) ?? printedValue(value)}`];
    })
    .join('\n');
  const text = content.type === 'MixedContent' ? content.text?.value : undefined;
  if (list === '') return text;
  return text?.trim() ? `${text.trimEnd()}\n\n${list}` : list;
}

/**
 * The resolved content of a phase with the places it was written at.
 *
 * @internal Shared by the resolvers.
 */
export interface PlacedSkillPhase extends SkillPhaseContent {
  /** The inline `@use` of the phase. */
  readonly loc: SourceLocation;
  readonly contextBlocks: { blockType: string; text: string; parts: readonly TextPart[] }[];
  /** The parts of the instructions. */
  readonly skillParts: readonly TextPart[];
}

/** A part whose lines are not lines of the file, so a finding names its start. */
function reshapedPart(text: string, loc: SourceLocation): TextPart {
  return { text, loc, reshaped: true };
}

/** The parts of a value in the text of a phase. A list has a part for each item. */
function valueParts(
  value: Value,
  loc: SourceLocation,
  itemLocs: readonly SourceLocation[] = []
): readonly TextPart[] {
  if (isNodeOfType(value, 'TextContent')) return textParts(value, loc);
  if (typeof value === 'string') return loc[TEXT_PARTS] ?? [{ text: value, loc }];
  if (!Array.isArray(value)) return [reshapedPart(printedValue(value), loc)];
  const isJoined = joinedText(plainValue(value)) !== undefined;
  return value.map((item, index) => {
    const plain = plainValue(item);
    // The same text as in the line, where `null` is empty. Else a part is found at another place
    const text = isJoined ? joinedText(plain)! : JSON.stringify(plain);
    return reshapedPart(text, itemLocs[index] ?? loc);
  });
}

/** A part with its lines indented as in `printedEntry`. A finding still names its own line. */
function indentedPart(part: TextPart): TextPart {
  return replacedText(part, /(\n)/g, () => ENTRY_LINE);
}

/** The parts of the entries of a list, each with its dash. One without a text has none. */
function entryParts(
  values: readonly Value[],
  loc: SourceLocation,
  locs: readonly SourceLocation[]
): readonly TextPart[] {
  return values.flatMap((value, index) => {
    const at = locs[index] ?? loc;
    if (printedEntry(value).trim() === '') return [];
    // The lines of a string can only be counted from its own place
    const isUnplaced = typeof value === 'string' && !locs[index];
    const parts = isUnplaced ? [reshapedPart(value, at)] : valueParts(value, at);
    return [reshapedPart('-', at), ...parts.map(indentedPart)];
  });
}

/** The values of fields by name. The last one counts when a name is written twice. */
function valuesByName(
  fields: readonly (FieldEntry | ObjectFieldNode)[]
): ReadonlyMap<string, ValueNode> {
  return new Map(fields.map(({ name, value }) => [name, value]));
}

/** The written values of the fields of a block. */
function writtenValues(body: BlockBody | undefined): ReadonlyMap<string, ValueNode> {
  return valuesByName(body?.entries.filter((entry) => entry.type === 'FieldEntry') ?? []);
}

/**
 * The parts of the text which `blockContentText` gives for a block, each with its place in the
 * file.
 *
 * @internal Shared by the resolvers.
 */
export function blockTextParts({ content, canonicalBody, loc }: Block): readonly TextPart[] {
  if (content.type === 'TextContent') return textParts(content, loc);
  const dashes = (canonicalBody?.entries ?? [])
    .filter((entry) => entry.type === 'ListEntry')
    .map((entry) => entry.value.loc);
  if (content.type === 'ArrayContent') {
    return entryParts(content.elements, loc, dashes);
  }
  const text = content.type === 'MixedContent' ? content.text : undefined;
  const written = writtenValues(canonicalBody);
  const fields = Object.entries(printedFields(content)).flatMap(([name, value]) => {
    const node = written.get(name);
    const at = node?.loc ?? (name === 'items' ? dashes[0] : undefined) ?? loc;
    const own = node?.type === 'ArrayValueNode' ? node.elements.map((item) => item.loc) : [at];
    if (isEntries(name, value)) return entryParts(value, at, [...dashes, ...own]);
    if (isEmpty(value)) return [];
    return [reshapedPart(`- ${printedName(name)}:`, at), ...valueParts(value, at, own)];
  });
  return text ? [...textParts(text, loc), ...fields] : fields;
}

/**
 * The parts of the `content` of a skill in a `@skills` block.
 *
 * @internal Shared by the resolvers.
 */
export function skillContentParts(
  skill: Readonly<Record<string, Value>>,
  name: string,
  { canonicalBody, loc }: Block
): readonly TextPart[] {
  const content = skill['content'];
  if (content === undefined || ownText(content) === undefined) return [];
  const written = writtenValues(canonicalBody).get(name);
  const field =
    written?.type === 'ObjectValueNode' ? valuesByName(written.fields).get('content') : undefined;
  return valueParts(content, field?.loc ?? loc);
}

/**
 * The location of a skill text which is made of its own text and its phases. It is `own` with
 * the place of each part, so a finding names the file and the line of its text.
 *
 * @internal Shared by the resolvers.
 */
export function composedLocation(
  own: SourceLocation,
  skillParts: readonly TextPart[],
  phases: readonly PlacedSkillPhase[]
): SourceLocation {
  const parts = phases.flatMap((phase) => {
    const { loc, contextBlocks, skillParts: text } = phase;
    const heading = (written: string): TextPart => reshapedPart(written, loc);
    return [
      heading(phaseTitle(phase)),
      ...contextBlocks.flatMap((block) => [heading(phaseHeading(block.blockType)), ...block.parts]),
      ...(text.length > 0 ? [heading(phaseHeading('instructions')), ...text] : []),
    ];
  });
  return { ...own, [TEXT_PARTS]: [...skillParts, ...parts] };
}
