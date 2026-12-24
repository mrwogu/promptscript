import type { BlockContent, SkillContractField, Value } from './types/index.js';
import { authoredFields, isNodeOfType } from './utils/content-nodes.js';
import { entriesFirst, valueText } from './utils/plain-value.js';
import { textField, textList } from './utils/text-field.js';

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

/**
 * Render a composed skill phase with a portable source marker.
 * Callers build the label with `getSkillPhaseSourceLabel`, so the marker never
 * holds an absolute path. Full source paths remain in the resolver's
 * provenance metadata.
 */
export function buildSkillPhaseSection(phase: SkillPhaseContent, sourceLabel: string): string {
  const lines = [
    `## Phase ${phase.phaseNumber}: ${phase.name}`,
    `<!-- composed-from: ${sourceLabel} -->`,
  ];
  for (const context of phase.contextBlocks) {
    const heading = context.blockType.charAt(0).toUpperCase() + context.blockType.slice(1);
    lines.push('', `### ${heading}`, context.text);
  }
  if (phase.skillContent) {
    lines.push('', '### Instructions', phase.skillContent);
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
  return {
    description: textField(skill['description']),
    content: ownText(skill['content']),
    allowedTools: textList(skill['allowedTools']),
    references: textList(skill['references']),
    requires: textList(skill['requires']),
    inputs: authoredFields(skill['inputs']),
    outputs: authoredFields(skill['outputs']),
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

/**
 * The content of a block as text for a composed phase: its text, then a line for each field.
 * Dash entries next to fields are the field `items`. Undefined for an empty block.
 *
 * @internal Shared by the resolvers.
 */
export function blockContentText(content: BlockContent): string | undefined {
  if (content.type === 'TextContent') return content.value;
  const line = (value: Value): string => ownText(value) ?? valueText(value);
  if (content.type === 'ArrayContent') {
    return content.elements.map((element) => `- ${line(element)}`).join('\n') || undefined;
  }
  const { properties, listItems = [] } = content;
  const fields =
    listItems.length > 0
      ? { ...properties, items: entriesFirst(listItems, properties['items']) }
      : properties;
  const list = Object.entries(fields)
    .map(([name, value]) => `- ${name}: ${line(value)}`)
    .join('\n');
  const text = content.type === 'MixedContent' ? content.text?.value : undefined;
  if (list === '') return text;
  return text?.trim() ? `${text.trimEnd()}\n\n${list}` : list;
}
