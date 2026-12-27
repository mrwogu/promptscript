import {
  canLimitEntries,
  findClosestMatch,
  isKnownTarget,
  KNOWN_TARGETS,
  limitedEntryFields,
  narrowingImport,
  ONLY_FOR_FIELD,
  onlyForTargets,
  type Block,
  type Value,
} from '@promptscript/core';
import type { RuleContext, ValidationRule, ValidatorTarget } from '../types.js';
import { blockEntries, textsOf } from './skill-fields.js';

/** Where an entry names other entries, by block and field. */
const REFERENCES: readonly (readonly [block: string, field: string, target: string])[] = [
  ['guards', 'requires', 'guards'],
  ['skills', 'requires', 'skills'],
  ['agents', 'skills', 'skills'],
  ['agents', 'mcpServers', 'mcpServers'],
];

function overrideNames(entry: Value): string[] {
  const overrides = limitedEntryFields(limitedEntryFields(entry)?.['targets']);
  return overrides ? Object.keys(overrides) : [];
}

function quoted(names: readonly string[]): string {
  return names.map((name) => `"${name}"`).join(', ');
}

function checkValue(ctx: RuleContext, block: Block, label: string, value: Value): void {
  const targets = onlyForTargets({ [ONLY_FOR_FIELD]: value }) ?? [];
  const size = Array.isArray(value) ? value.length : 1;
  if (targets.length === 0 || targets.length < size) {
    ctx.report({
      message: `${label}: ${ONLY_FOR_FIELD} must name at least one target`,
      location: block.loc,
      suggestion: `Write target names, for example ${ONLY_FOR_FIELD}: ["claude"], or remove the field for all targets.`,
    });
  }
  const configured = new Set(ctx.config.targets?.map(({ name }) => name));
  for (const name of targets.filter(
    (target) => !isKnownTarget(target) && !configured.has(target)
  )) {
    const closest = findClosestMatch(name, [...KNOWN_TARGETS], 2);
    ctx.report({
      message: `${label}: unknown target "${name}" in ${ONLY_FOR_FIELD}`,
      location: block.loc,
      suggestion: closest
        ? `Did you mean "${closest.match}"?`
        : 'Use a target name from promptscript.yaml, for example claude or factory.',
    });
  }
}

function checkOverrides(
  ctx: RuleContext,
  block: Block,
  label: string,
  entry: Value,
  targets: readonly string[] | undefined
): void {
  const overrides = limitedEntryFields(limitedEntryFields(entry)?.['targets']) ?? {};
  for (const name of overrideNames(entry)) {
    if (limitedEntryFields(overrides[name])?.[ONLY_FOR_FIELD] !== undefined) {
      ctx.report({
        message: `${label}: targets.${name} can not contain ${ONLY_FOR_FIELD}`,
        location: block.loc,
        suggestion: `Write ${ONLY_FOR_FIELD} next to targets.`,
      });
    }
    if (targets && !targets.includes(name)) {
      ctx.report({
        message: `${label}: targets.${name} has no effect, ${ONLY_FOR_FIELD} leaves ${name} out`,
        severity: 'warning',
        location: block.loc,
        suggestion: `Add "${name}" to ${ONLY_FOR_FIELD}, or remove targets.${name}.`,
      });
    }
  }
}

function checkConfigured(
  ctx: RuleContext,
  block: Block,
  name: string,
  entry: Value,
  targets: readonly string[]
): void {
  const configured = ctx.config.targets ?? [];
  if (configured.length === 0) return;
  const label = `@${block.name} "${name}"`;
  const leftOut = configured.filter((target) => !targets.includes(target.name));
  if (leftOut.length === configured.length) {
    ctx.report({
      message: `${label}: no configured target gets this entry, ${ONLY_FOR_FIELD} names ${quoted(targets)}`,
      severity: 'warning',
      location: block.loc,
      suggestion: `Configure one of these targets, or change ${ONLY_FOR_FIELD}.`,
    });
  }

  const importedFrom = narrowingImport(entry);
  if (importedFrom !== undefined && leftOut.length > 0) {
    ctx.report({
      message:
        `${label}: the ${ONLY_FOR_FIELD} list comes from the import "${importedFrom}", ` +
        `so these targets do not get the entry: ${leftOut.map((target) => target.name).join(', ')}`,
      severity: 'warning',
      location: block.loc,
      suggestion: `Write ${ONLY_FOR_FIELD} in an @extend with every target which needs it.`,
    });
  }

  const listField = { skills: 'includeSkills', agents: 'includeAgents' }[block.name];
  for (const target of listField ? leftOut : []) {
    const listed = target[listField as 'includeSkills' | 'includeAgents'];
    if (!Array.isArray(listed) || !listed.includes(name)) continue;
    ctx.report({
      message: `${label}: ${listField} of ${target.name} names it, but ${ONLY_FOR_FIELD} leaves ${target.name} out`,
      severity: 'warning',
      location: block.loc,
      suggestion: `Add "${target.name}" to ${ONLY_FOR_FIELD}, or remove the name from ${listField}.`,
    });
  }
}

/** The configured targets which get the first entry and not the second. */
function targetsWithoutReference(
  configured: readonly ValidatorTarget[],
  entry: Value,
  referenced: Value
): string[] {
  const own = onlyForTargets(entry);
  const other = onlyForTargets(referenced);
  if (!other) return [];
  return configured
    .map(({ name }) => name)
    .filter((name) => (own?.includes(name) ?? true) && !other.includes(name));
}

function checkReferences(ctx: RuleContext): void {
  const configured = ctx.config.targets ?? [];
  const blockOf = (name: string): Block | undefined =>
    ctx.ast.blocks.find((block) => block.name === name);
  for (const [blockName, field, referencedBlock] of REFERENCES) {
    const block = blockOf(blockName);
    const referenced = blockEntries(blockOf(referencedBlock));
    const found = Object.entries(blockEntries(block)).flatMap(([name, entry]) => {
      const value = limitedEntryFields(entry)?.[field];
      return textsOf(Array.isArray(value) ? value : [])
        .filter((reference) => Object.hasOwn(referenced, reference))
        .map((reference) => ({
          name,
          reference,
          missing: targetsWithoutReference(configured, entry, referenced[reference]!),
        }));
    });
    for (const { name, reference, missing } of found.filter((item) => item.missing.length > 0)) {
      ctx.report({
        message: `@${blockName} "${name}": "${reference}" in ${field} is left out for ${missing.join(', ')} by its ${ONLY_FOR_FIELD}`,
        severity: 'warning',
        location: block!.loc,
        suggestion: `Give "${reference}" the same ${ONLY_FOR_FIELD} targets as "${name}".`,
      });
    }
  }
}

/**
 * PS051: Valid onlyFor lists.
 *
 * An `onlyFor` list needs known target names. Warnings name the lists which leave
 * a configured target out in a way that the rest of the project does not expect.
 */
export const validOnlyFor: ValidationRule = {
  id: 'PS051',
  name: 'valid-only-for',
  description: 'onlyFor must name known targets, and the project must agree with it',
  defaultSeverity: 'error',
  validate: (ctx) => {
    for (const block of ctx.ast.blocks.filter(({ name }) => canLimitEntries(name))) {
      for (const [name, entry] of Object.entries(blockEntries(block))) {
        if (name === ONLY_FOR_FIELD && !limitedEntryFields(entry)) {
          ctx.report({
            message: `@${block.name}: ${ONLY_FOR_FIELD} belongs into an entry, not into the block`,
            location: block.loc,
            suggestion: `Write ${ONLY_FOR_FIELD} in each entry which it is for.`,
          });
          continue;
        }
        const label = `@${block.name} "${name}"`;
        const targets = onlyForTargets(entry);
        checkOverrides(ctx, block, label, entry, targets);
        if (!targets) continue;
        checkValue(ctx, block, label, limitedEntryFields(entry)![ONLY_FOR_FIELD]!);
        checkConfigured(ctx, block, name, entry, targets);
      }
    }
    checkReferences(ctx);
  },
};
