import type { BlockContent, ExtendBlock, Block, ProvenanceEvent, Value } from './types/index.js';
import { SKILL_REPLACE_PROPERTY_NAMES } from './block-override.js';
import { collectProvenanceEvents, type ProvenanceEventOptions } from './provenance.js';
import { SKILL_APPEND_PROPERTIES, SKILL_MERGE_PROPERTIES } from './skill-layers.js';
import { isContentNode, isNodeOfType } from './utils/index.js';

function isValueRecord(value: unknown): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const SKILL_REPLACE_PROPERTIES = new Set<string>(SKILL_REPLACE_PROPERTY_NAMES);

interface SkillLayerTraceEntry {
  readonly property: string;
  readonly strategy: string;
  readonly action: ProvenanceEvent['action'];
  readonly source: string;
}

function isProvenanceAction(value: unknown): value is ProvenanceEvent['action'] {
  return (
    value === 'declared' ||
    value === 'selected' ||
    value === 'merged' ||
    value === 'appended' ||
    value === 'replaced' ||
    value === 'removed' ||
    value === 'composed'
  );
}

function getSkillProperties(content: BlockContent): Record<string, Value> | undefined {
  return content.type === 'ObjectContent' || content.type === 'MixedContent'
    ? content.properties
    : undefined;
}

function contentAtPath(content: BlockContent, path: string): BlockContent | undefined {
  const parts = path.split('.').slice(1);
  let value: unknown = content;
  for (const part of parts) {
    if (isValueRecord(value)) {
      if (isNodeOfType(value, 'ObjectContent') || isNodeOfType(value, 'MixedContent')) {
        value = value.properties[part];
      } else {
        value = value[part];
      }
    } else {
      return undefined;
    }
  }
  if (isContentNode(value)) return value;
  if (isValueRecord(value)) {
    return {
      type: 'ObjectContent',
      properties: value,
      loc: content.loc,
    };
  }
  if (typeof value === 'string') {
    return { type: 'TextContent', value, loc: content.loc };
  }
  return undefined;
}

const skillNameOf = ([block, name]: string[]): string | undefined =>
  block === 'skills' && name ? name : undefined;

function getSkillLayerTrace(
  content: BlockContent,
  targetPath: string,
  eventPath: string,
  sourceFile: string
): Pick<ProvenanceEvent, 'action' | 'strategy'> | undefined {
  const properties = getSkillProperties(content);
  if (!properties) return undefined;

  const eventParts = eventPath.split('.');
  const skillName = skillNameOf(targetPath.split('.')) ?? skillNameOf(eventParts);
  if (!skillName) return undefined;

  const skill = properties[skillName];
  if (!isValueRecord(skill)) return undefined;
  const propertyIndex = 2;
  const property = eventParts[propertyIndex]?.split('[')[0];
  if (!property) return undefined;

  const layerTrace = skill['__layerTrace'];
  if (!Array.isArray(layerTrace)) return undefined;
  const matching = layerTrace.flatMap((entry): SkillLayerTraceEntry[] => {
    if (!isValueRecord(entry)) return [];
    const entryProperty = entry['property'];
    const strategy = entry['strategy'];
    const action = entry['action'];
    const source = entry['source'];
    if (
      typeof entryProperty !== 'string' ||
      typeof strategy !== 'string' ||
      !isProvenanceAction(action) ||
      typeof source !== 'string' ||
      entryProperty !== property ||
      source !== sourceFile
    ) {
      return [];
    }
    return [
      {
        property: entryProperty,
        strategy,
        action,
        source,
      },
    ];
  });
  /*
   * The trace is resolver metadata, so malformed entries are ignored instead
   * of making provenance collection fail.
   */
  const latest = matching.at(-1);
  if (!latest) return undefined;
  return { action: latest.action, strategy: latest.strategy };
}

function skillLayerDetails(
  content: BlockContent | undefined,
  targetPath: string,
  sourceFile: string
): ProvenanceEventOptions['resolveDetails'] | undefined {
  if (!content || targetPath.split('.')[0] !== 'skills') {
    return undefined;
  }
  return (path: string) => {
    const traced = getSkillLayerTrace(content, targetPath, path, sourceFile);
    if (traced) return traced;
    const property = path.split('.')[2]?.split('[')[0];
    if (!property) return undefined;
    if (SKILL_REPLACE_PROPERTIES.has(property)) {
      return { action: 'replaced', strategy: 'replace' };
    }
    if (SKILL_APPEND_PROPERTIES.has(property)) {
      return { action: 'appended', strategy: 'append' };
    }
    if (SKILL_MERGE_PROPERTIES.has(property)) {
      return { action: 'merged', strategy: 'merge' };
    }
    return undefined;
  };
}

/**
 * The events of an applied `@extend`. A field of a skill is replaced, appended or merged, as
 * its kind says. A field with `!` is replaced.
 *
 * @param extension - The statement
 * @param targetPath - Path of the value in the blocks
 * @param blocks - The blocks before and after the statement
 *
 * @internal Shared by the resolvers.
 */
export function collectExtensionEvents(
  extension: ExtendBlock,
  targetPath: string,
  blocks: { readonly before: readonly Block[]; readonly after: readonly Block[] }
): ProvenanceEvent[] {
  const rootName = targetPath.split('.')[0];
  const base = blocks.before.find(({ name }) => name === rootName);
  const final = blocks.after.find(({ name }) => name === rootName);
  return collectProvenanceEvents(
    extension.canonicalBody,
    targetPath,
    'extend',
    extension.loc,
    'merged',
    rootName === 'skills' ? 'mixed' : 'merge',
    {
      finalContent: final && contentAtPath(final.content, targetPath),
      finalBody: final?.canonicalBody,
      baseContent: base?.content,
      replacedFields: extension.replacements?.map(({ property }) => property),
      resolveDetails: skillLayerDetails(final?.content, targetPath, extension.loc.file),
    }
  );
}
