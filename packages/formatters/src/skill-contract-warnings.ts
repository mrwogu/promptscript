import {
  isKnownTarget,
  isPromptTarget,
  resolveTargetVersion,
  TARGET_CAPABILITIES,
  type Program,
  type SourceLocation,
  type Value,
} from '@promptscript/core';
import { isMap, parseDocument } from 'yaml';
import { isSafeFileName, isSkillIncluded } from './base-formatter.js';
import type { FormatOptions, FormatterOutput, FormatterWarning } from './types.js';

/**
 * Stable diagnostic code for skill contracts (`inputs` / `outputs`) that a
 * target does not write to its skill files.
 */
const SKILL_CONTRACT_CODE = 'PS4005';

const CONTRACT_KEYS = ['inputs', 'outputs'] as const;

type ContractKey = (typeof CONTRACT_KEYS)[number];

/**
 * Targets whose SKILL.md writer keeps only an allow-list of frontmatter keys.
 * They drop the contract even for a skill that comes from a SKILL.md file.
 */
const FRONTMATTER_FILTERING_TARGETS: ReadonlySet<string> = new Set(['factory']);

/** GitHub writes every skill name. Other targets skip unsafe ones. */
function writesSkillName(target: string, name: string): boolean {
  return target === 'github' || isSafeFileName(name);
}

function isRecord(value: Value | undefined): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Keys the compiler attaches to a resolved object. They are not contract
 * fields, unlike a user-written field that merely starts with `__`.
 */
const COMPILER_METADATA_KEYS: ReadonlySet<string> = new Set([
  '__baseSource',
  '__composedFrom',
  '__layerTrace',
  '__rawFrontmatter',
]);

function hasFields(value: Value | undefined): boolean {
  return isRecord(value) && Object.keys(value).some((key) => !COMPILER_METADATA_KEYS.has(key));
}

function skillEntries(
  ast: Program
): { readonly location: SourceLocation; readonly entries: Record<string, Value> } | undefined {
  const block = ast.blocks.find((candidate) => candidate.name === 'skills');
  if (!block) return undefined;
  if (block.content.type !== 'ObjectContent' && block.content.type !== 'MixedContent') {
    return undefined;
  }
  return { location: block.loc, entries: block.content.properties };
}

/** What the resolver assumes when a SKILL.md field leaves an attribute out. */
const FIELD_DEFAULTS: Readonly<Record<string, unknown>> = { description: '', type: 'string' };

const FIELD_ATTRIBUTES = ['description', 'type', 'options', 'default'] as const;

/** A `.prs` file can set an attribute as a text block or an unquoted type. */
function plainValue(value: Value | undefined): unknown {
  if (!isRecord(value)) return value;
  if (value['type'] === 'TextContent') return value['value'];
  // A SKILL.md contract has no range type, the resolver writes it as a number.
  if (value['type'] === 'TypeExpression') {
    return value['kind'] === 'range' ? 'number' : value['kind'];
  }
  return value;
}

/** `enum("a", "b")` sets the options through the type. */
function declaredValue(field: Record<string, Value>, attribute: string): unknown {
  const type = field['type'];
  if (attribute === 'options' && field['options'] === undefined && isRecord(type)) {
    const constraints = type['constraints'];
    if (isRecord(constraints)) return constraints['options'];
  }
  return plainValue(field[attribute]);
}

/**
 * The resolver converts a SKILL.md default to the declared type. A default set
 * in a `.prs` file is written as it is, so both forms have to match.
 */
function typedDefault(value: unknown, type: unknown): unknown {
  if (type === 'string' && (typeof value === 'number' || typeof value === 'boolean')) {
    return String(value);
  }
  if (type === 'number' && typeof value === 'string' && value.trim() !== '') return Number(value);
  if (type === 'boolean' && (value === 'true' || value === 'false')) return value === 'true';
  return value;
}

function isWrittenField(declared: Value | undefined, written: Value | undefined): boolean {
  if (!isRecord(written)) return false;
  if (!isRecord(declared)) return true;
  return FIELD_ATTRIBUTES.every((attribute) => {
    const value = declaredValue(declared, attribute);
    if (value === undefined) return true;
    const copied =
      attribute === 'default'
        ? [written['default'], typedDefault(written['default'], written['type'] ?? 'string')]
        : [written[attribute] ?? FIELD_DEFAULTS[attribute]];
    // The resolver ignores outer spaces of a description and keeps the SKILL.md text.
    const comparable = (item: unknown): string =>
      JSON.stringify(attribute === 'description' && typeof item === 'string' ? item.trim() : item);
    return copied.some((candidate) => comparable(value) === comparable(candidate));
  });
}

/**
 * The parts of a contract that the copied SKILL.md frontmatter does not hold:
 * `inputs` when the whole key is missing, `inputs.query` when only that field is
 * missing or has another definition there.
 */
function missingFromFrontmatter(
  rawFrontmatter: string,
  skill: Record<string, Value>,
  keys: readonly ContractKey[]
): readonly string[] {
  const document = parseDocument(rawFrontmatter);
  const frontmatter = isMap(document.contents) ? (document.toJS() as Record<string, Value>) : {};
  return keys.flatMap((key) => {
    const declared = skill[key];
    const written = frontmatter[key];
    if (!isRecord(declared)) return [];
    if (!isRecord(written) || Object.keys(written).length === 0) return [key];
    return Object.entries(declared)
      .filter(
        ([field, value]) =>
          !COMPILER_METADATA_KEYS.has(field) && !isWrittenField(value, written[field])
      )
      .map(([field]) => `${key}.${field}`);
  });
}

function droppedContract(skill: Record<string, Value>, filtering: boolean): readonly string[] {
  const declared = CONTRACT_KEYS.filter((key) => hasFields(skill[key]));
  const rawFrontmatter = skill['__rawFrontmatter'];
  if (filtering || declared.length === 0 || typeof rawFrontmatter !== 'string') return declared;
  return missingFromFrontmatter(rawFrontmatter, skill, declared);
}

function suggestionFor(target: string, filtering: boolean, fromSkillFile: boolean): string {
  if (filtering) {
    return `${target} accepts only a fixed set of SKILL.md frontmatter keys. Describe the expected input and output in the skill body, or compile a target that keeps the contract.`;
  }
  if (fromSkillFile) {
    return 'The SKILL.md frontmatter is copied as it is. Declare the contract there, or describe the expected input and output in the skill body.';
  }
  return 'The contract is written only for a skill that comes from a SKILL.md file. Move the skill into a SKILL.md file, or describe the expected input and output in the skill body.';
}

/**
 * Warn when a skill declares `inputs` or `outputs` but the target does not
 * write them to its skill file.
 *
 * A target writes the contract only for a skill that comes from a SKILL.md
 * file, because the frontmatter of that file is copied as it is. The resolver
 * writes a contract set in a `.prs` file into that frontmatter. A skill
 * defined in a `.prs` file has no frontmatter, so its skill file holds only
 * the fields the target generates. Targets that filter the frontmatter
 * (Factory) drop the contract in all cases.
 *
 * Targets that emit no skill files at all are reported through the resource
 * warnings, so they are skipped here.
 *
 * @internal
 */
export function getSkillContractWarnings(
  ast: Program,
  target: string,
  options: FormatOptions | undefined
): FormatterWarning[] {
  if (!isKnownTarget(target) || isPromptTarget(target)) return [];

  const skills = skillEntries(ast);
  if (!skills) return [];

  const capability = TARGET_CAPABILITIES[target];
  if (capability.unsupportedBlocks.includes('skills')) return [];
  const resource = capability.resources.find((candidate) => candidate.kind === 'skills');
  if (!resource?.versions.includes(resolveTargetVersion(capability, options?.version))) {
    return [];
  }

  const filtering = FRONTMATTER_FILTERING_TARGETS.has(target);
  const warnings: FormatterWarning[] = [];

  for (const [name, skill] of Object.entries(skills.entries)) {
    if (COMPILER_METADATA_KEYS.has(name) || !isRecord(skill)) continue;
    if (!writesSkillName(target, name) || !isSkillIncluded(name, options)) continue;

    const dropped = droppedContract(skill, filtering);
    if (dropped.length === 0) continue;
    const lost = dropped.some((part) => part.includes('.'))
      ? 'that part of the contract'
      : 'the contract';

    warnings.push({
      code: SKILL_CONTRACT_CODE,
      ruleName: 'target-compatibility',
      message: `Target "${target}" does not write ${dropped.join(' and ')} of skill "${name}" to its skill file and will omit ${lost}.`,
      suggestion: suggestionFor(target, filtering, typeof skill['__rawFrontmatter'] === 'string'),
      location: skills.location,
    });
  }

  return warnings;
}

/** @internal */
export function appendSkillContractWarnings(
  output: FormatterOutput,
  ast: Program,
  target: string,
  options: FormatOptions | undefined
): FormatterOutput {
  const warnings = getSkillContractWarnings(ast, target, options);
  if (warnings.length === 0) return output;
  return {
    ...output,
    warnings: [...(output.warnings ?? []), ...warnings],
  };
}
