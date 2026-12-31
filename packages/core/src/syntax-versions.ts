import { compareVersions, isValidVersion } from './utils/version.js';
import type { Block, Program, SourceLocation } from './types/index.js';
import { targetListLocations } from './only-for.js';

/**
 * Syntax features that are versioned independently from block availability.
 */
export const SYNTAX_FEATURES = {
  REGULAR_BLOCK_REPLACE: 'regular-block-replace',
  ORDERED_OPERATIONS: 'ordered-operations',
  SECTION_HEADER_OVERRIDE: 'section-header-override',
  EXPLICIT_OVERRIDE: 'explicit-override',
  ENV_VAR_VALUE: 'env-var-value',
  PROMPT_DEFINITIONS: 'prompt-definitions',
  LONG_TEXT_FENCE: 'long-text-fence',
  ONLY_FOR: 'only-for',
} as const;

export type SyntaxFeature = (typeof SYNTAX_FEATURES)[keyof typeof SYNTAX_FEATURES];

/**
 * A syntax feature found in a parsed program.
 */
export interface SyntaxFeatureUsage {
  feature: SyntaxFeature;
  location: SourceLocation;
}

/**
 * Definition of a syntax version's capabilities.
 * Block lists are cumulative — each version includes all blocks from prior versions.
 */
export interface SyntaxVersionDef {
  /** All block types valid for this version (cumulative, not delta) */
  readonly blocks: readonly string[];
  /** All non-block syntax features valid for this version (cumulative, not delta) */
  readonly features: readonly SyntaxFeature[];
}

const SYNTAX_1_6_0: SyntaxVersionDef = {
  blocks: [
    'identity',
    'context',
    'standards',
    'restrictions',
    'knowledge',
    'shortcuts',
    'commands',
    'guards',
    'params',
    'skills',
    'local',
    'agents',
    'workflows',
    'hooks',
    'mcpServers',
    'plugins',
    'prompts',
    'examples',
  ],
  features: [
    SYNTAX_FEATURES.REGULAR_BLOCK_REPLACE,
    SYNTAX_FEATURES.ORDERED_OPERATIONS,
    SYNTAX_FEATURES.SECTION_HEADER_OVERRIDE,
    SYNTAX_FEATURES.EXPLICIT_OVERRIDE,
    SYNTAX_FEATURES.ENV_VAR_VALUE,
    SYNTAX_FEATURES.PROMPT_DEFINITIONS,
  ],
};

const SYNTAX_1_7_0: SyntaxVersionDef = {
  blocks: SYNTAX_1_6_0.blocks,
  features: [...SYNTAX_1_6_0.features, SYNTAX_FEATURES.LONG_TEXT_FENCE],
};

/**
 * Registry of known PromptScript syntax versions and their supported blocks.
 */
export const SYNTAX_VERSIONS: Readonly<Record<string, SyntaxVersionDef>> = {
  '1.0.0': {
    blocks: [
      'identity',
      'context',
      'standards',
      'restrictions',
      'knowledge',
      'shortcuts',
      'commands',
      'guards',
      'params',
      'skills',
      'local',
    ],
    features: [],
  },
  '1.1.0': {
    blocks: [
      'identity',
      'context',
      'standards',
      'restrictions',
      'knowledge',
      'shortcuts',
      'commands',
      'guards',
      'params',
      'skills',
      'local',
      'agents',
      'workflows',
      'prompts',
    ],
    features: [],
  },
  '1.2.0': {
    blocks: [
      'identity',
      'context',
      'standards',
      'restrictions',
      'knowledge',
      'shortcuts',
      'commands',
      'guards',
      'params',
      'skills',
      'local',
      'agents',
      'workflows',
      'prompts',
      'examples',
    ],
    features: [],
  },
  '1.3.0': {
    blocks: [
      'identity',
      'context',
      'standards',
      'restrictions',
      'knowledge',
      'shortcuts',
      'commands',
      'guards',
      'params',
      'skills',
      'local',
      'agents',
      'workflows',
      'prompts',
      'examples',
    ],
    features: [SYNTAX_FEATURES.REGULAR_BLOCK_REPLACE],
  },
  '1.4.0': {
    blocks: [
      'identity',
      'context',
      'standards',
      'restrictions',
      'knowledge',
      'shortcuts',
      'commands',
      'guards',
      'params',
      'skills',
      'local',
      'agents',
      'workflows',
      'hooks',
      'mcpServers',
      'plugins',
      'prompts',
      'examples',
    ],
    features: [SYNTAX_FEATURES.REGULAR_BLOCK_REPLACE],
  },
  '1.5.0': {
    blocks: [
      'identity',
      'context',
      'standards',
      'restrictions',
      'knowledge',
      'shortcuts',
      'commands',
      'guards',
      'params',
      'skills',
      'local',
      'agents',
      'workflows',
      'hooks',
      'mcpServers',
      'plugins',
      'prompts',
      'examples',
    ],
    features: [
      SYNTAX_FEATURES.REGULAR_BLOCK_REPLACE,
      SYNTAX_FEATURES.ORDERED_OPERATIONS,
      SYNTAX_FEATURES.SECTION_HEADER_OVERRIDE,
      SYNTAX_FEATURES.EXPLICIT_OVERRIDE,
      SYNTAX_FEATURES.ENV_VAR_VALUE,
    ],
  },
  '1.6.0': SYNTAX_1_6_0,
  '1.7.0': SYNTAX_1_7_0,
  '1.8.0': {
    blocks: SYNTAX_1_7_0.blocks,
    features: [...SYNTAX_1_7_0.features, SYNTAX_FEATURES.ONLY_FOR],
  },
};

/** Syntax version that new files declare and `prs upgrade` writes. */
export const LATEST_SYNTAX_VERSION = '1.6.0';

/**
 * Get the latest known syntax version.
 */
export function getLatestSyntaxVersion(): string {
  return LATEST_SYNTAX_VERSION;
}

/**
 * Get the highest syntax version in the registry, which can be above the
 * default version that new files are written with.
 */
export function getHighestKnownSyntaxVersion(): string {
  return Object.keys(SYNTAX_VERSIONS).reduce(
    (a, b) => (compareVersions(a, b) >= 0 ? a : b),
    '0.0.0'
  );
}

/**
 * Check if a version string is a known syntax version.
 */
export function isKnownSyntaxVersion(version: string): boolean {
  return version in SYNTAX_VERSIONS;
}

/**
 * Get the list of valid blocks for a known syntax version.
 * @returns Block list, or undefined if version is unknown
 */
export function getBlocksForVersion(version: string): readonly string[] | undefined {
  return SYNTAX_VERSIONS[version]?.blocks;
}

/**
 * Get the list of non-block syntax features for a known syntax version.
 * @returns Feature list, or undefined if version is unknown
 */
export function getFeaturesForVersion(version: string): readonly SyntaxFeature[] | undefined {
  return SYNTAX_VERSIONS[version]?.features;
}

/**
 * Get the minimum syntax version that supports a given block type.
 * @returns Version string, or undefined if the block is not in any known version
 */
export function getMinimumVersionForBlock(blockName: string): string | undefined {
  const versions = Object.keys(SYNTAX_VERSIONS).sort((a, b) => compareVersions(a, b));
  for (const version of versions) {
    if (SYNTAX_VERSIONS[version]!.blocks.includes(blockName)) {
      return version;
    }
  }
  return undefined;
}

/**
 * Get the minimum syntax version that supports a non-block feature.
 * @returns Version string, or undefined if the feature is not registered
 */
export function getMinimumVersionForFeature(feature: SyntaxFeature): string | undefined {
  const versions = Object.keys(SYNTAX_VERSIONS).sort((a, b) => compareVersions(a, b));
  for (const version of versions) {
    if (SYNTAX_VERSIONS[version]!.features.includes(feature)) {
      return version;
    }
  }
  return undefined;
}

/**
 * Select declaration-ordered resolution for syntax 1.5.0+ or ordered features.
 *
 * @internal Used by the resolver for sequential operations.
 */
export function usesSequentialOperations(ast: Program): boolean {
  return getSyntaxFeatureUsages(ast).some(
    (usage) =>
      usage.feature === SYNTAX_FEATURES.ORDERED_OPERATIONS ||
      usage.feature === SYNTAX_FEATURES.EXPLICIT_OVERRIDE
  );
}

function hasPromptContent(content: Block['content']): boolean {
  switch (content.type) {
    case 'ObjectContent':
    case 'MixedContent':
      return Object.keys(content.properties).length > 0;
    case 'TextContent':
      return content.value.trim().length > 0;
    case 'ArrayContent':
      return content.elements.length > 0;
  }
}

/**
 * Find all versioned non-block syntax features used by a parsed program.
 */
export function getSyntaxFeatureUsages(ast: Program): SyntaxFeatureUsage[] {
  const usages: SyntaxFeatureUsage[] = [...(ast.syntaxFeatures ?? [])];
  const syntaxVersion = ast.meta?.fields['syntax'];
  const minimumOrderedVersion = getMinimumVersionForFeature(SYNTAX_FEATURES.ORDERED_OPERATIONS);
  if (
    typeof syntaxVersion === 'string' &&
    minimumOrderedVersion !== undefined &&
    isValidVersion(syntaxVersion) &&
    compareVersions(syntaxVersion, minimumOrderedVersion) >= 0
  ) {
    usages.push({
      feature: SYNTAX_FEATURES.ORDERED_OPERATIONS,
      location: ast.meta?.loc ?? ast.loc,
    });
  }
  for (const ext of ast.extends) {
    for (const modifier of ext.replacements ?? []) {
      usages.push({
        feature: SYNTAX_FEATURES.REGULAR_BLOCK_REPLACE,
        location: modifier.loc,
      });
    }
  }
  for (const override of ast.overrides ?? []) {
    usages.push({
      feature: SYNTAX_FEATURES.EXPLICIT_OVERRIDE,
      location: override.loc,
    });
  }

  const prompts = ast.blocks.find((block) => block.name === 'prompts');
  if (prompts && hasPromptContent(prompts.content)) {
    usages.push({
      feature: SYNTAX_FEATURES.PROMPT_DEFINITIONS,
      location: prompts.loc,
    });
  }

  for (const location of targetListLocations(ast)) {
    usages.push({ feature: SYNTAX_FEATURES.ONLY_FOR, location });
  }

  const seen = new Set<string>();
  return usages.filter((usage) => {
    const { file, line, column, offset } = usage.location;
    const key = `${usage.feature}\0${file}\0${line}\0${column}\0${offset ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
