import {
  canLimitEntries,
  droppedTargets,
  findClosestMatch,
  hasTargetLists,
  isAgentIncluded,
  isEntryFor,
  isKnownTarget,
  isSkillIncluded,
  KNOWN_TARGETS,
  limitedEntryFields,
  narrowingImport,
  ONLY_FOR_FIELD,
  onlyForTargets,
  plainWord,
  quoteShown,
  splitToolList,
  textField,
  toNativeAgentName,
  type Block,
  type Value,
} from '@promptscript/core';
import type { RuleContext, ValidationRule, ValidatorTarget } from '../types.js';
import { blockEntries, textsOf } from './skill-fields.js';
import { aboutValue } from './placeholder.js';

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
  return names
    .map((name) => {
      const isShown = isKnownTarget(name) || plainWord(name) !== undefined;
      return isShown ? `"${name}"` : 'a target which is not shown';
    })
    .join(', ');
}

/**
 * Whether a field `onlyFor` of a block is a list for the whole block. An entry can have this name
 * too, for example a shortcut with a text.
 */
function isListOfBlock(ctx: RuleContext, { name: blockName }: Block, value: Value): boolean {
  if (blockName === 'shortcuts' && textField(value) !== undefined) return false;
  if (Array.isArray(value)) return true;
  const [name] = onlyForTargets({ [ONLY_FOR_FIELD]: value }) ?? [];
  if (name === undefined || limitedEntryFields(value)) return false;
  return isKnownTarget(name) || (ctx.config.targets ?? []).some((target) => target.name === name);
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
    const word = plainWord(name);
    ctx.report({
      message: `${label}: unknown target${quoteShown(word)} in ${ONLY_FOR_FIELD}`,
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
  const losing = leftOut.filter((target) => isInConfig(target, block.name, name));
  if (importedFrom !== undefined && losing.length > 0) {
    ctx.report({
      message:
        `${label}: the ${ONLY_FOR_FIELD} list comes from the import "${importedFrom}", ` +
        `so these targets do not get the entry: ${losing.map((target) => target.name).join(', ')}`,
      severity: 'warning',
      location: block.loc,
      suggestion: `Write ${ONLY_FOR_FIELD} in an @extend with every target which needs it.`,
    });
  }

  const listField = { skills: 'includeSkills', agents: 'includeAgents' }[block.name];
  const names = block.name === 'agents' ? [name, toNativeAgentName(name)] : [name];
  for (const target of listField ? losing : []) {
    const listed = target[listField as 'includeSkills' | 'includeAgents'];
    if (!Array.isArray(listed) || !names.some((item) => listed.includes(item))) continue;
    ctx.report({
      message: `${label}: ${listField} of ${target.name} names it, but ${ONLY_FOR_FIELD} leaves ${target.name} out`,
      severity: 'warning',
      location: block.loc,
      suggestion: `Add "${target.name}" to ${ONLY_FOR_FIELD}, or remove the name from ${listField}.`,
    });
  }
}

/** Whether the filters of a target in the config let the entry through. */
function isInConfig(target: ValidatorTarget, blockName: string, name: string): boolean {
  if (blockName === 'agents') return isAgentIncluded(name, target);
  return blockName !== 'skills' || isSkillIncluded(name, target);
}

/** A list which an `@override` dropped, so the entry goes to every target now. */
function checkDropped(ctx: RuleContext, block: Block, label: string, entry: Value): void {
  const dropped = droppedTargets(entry);
  if (!dropped) return;
  ctx.report({
    ...aboutValue(...dropped),
    message: `${label}: an @override drops its ${ONLY_FOR_FIELD} list ${quoted(dropped)}, so every target gets the entry`,
    severity: 'warning',
    location: block.loc,
    suggestion: `Write ${ONLY_FOR_FIELD} in the @override, with every target which needs the entry.`,
  });
}

/** The servers which an `mcpServers` object names. One with a command or url is not from the block. */
function namedServers(servers: Value): string[] {
  return Object.entries(limitedEntryFields(servers) ?? {}).flatMap(([name, value]) => {
    const config = limitedEntryFields(value);
    if (!config) return value === true ? [name] : [];
    const isOff = config['disabled'] === true || config['enabled'] === false;
    const isInline = config['command'] !== undefined || config['url'] !== undefined;
    return isOff || isInline ? [] : [name];
  });
}

/** What an entry names in a field for one target. An agent can name others in `targets`. */
function namedFor(blockName: string, entry: Value, field: string, target: string): string[] {
  const fields = limitedEntryFields(entry);
  const override =
    blockName === 'agents'
      ? limitedEntryFields(limitedEntryFields(fields?.['targets'])?.[target])
      : undefined;
  const value = override && Object.hasOwn(override, field) ? override[field] : fields?.[field];
  if (value === undefined) return [];
  const text = blockName === 'agents' ? textField(value) : undefined;
  if (text !== undefined) return splitToolList(text);
  return field === 'mcpServers' && limitedEntryFields(value)
    ? namedServers(value)
    : textsOf([value].flat());
}

function checkReferences(ctx: RuleContext): void {
  const configured = ctx.config.targets ?? [];
  const blockOf = (name: string): Block | undefined =>
    ctx.ast.blocks.find((block) => block.name === name);
  for (const [blockName, field, referencedBlock] of REFERENCES) {
    const block = blockOf(blockName);
    const referenced = blockEntries(blockOf(referencedBlock));
    for (const [name, entry] of Object.entries(blockEntries(block))) {
      const missing = new Map<string, string[]>();
      const getting = configured
        .filter((target) => isEntryFor(entry, target.name) && isInConfig(target, blockName, name))
        .map((target) => target.name);
      for (const target of getting) {
        const leftOut = namedFor(blockName, entry, field, target).filter(
          (reference) =>
            Object.hasOwn(referenced, reference) && !isEntryFor(referenced[reference], target)
        );
        for (const reference of new Set(leftOut)) {
          missing.set(reference, [...(missing.get(reference) ?? []), target]);
        }
      }
      for (const [reference, targets] of missing) {
        ctx.report({
          message: `@${blockName} "${name}": "${reference}" in ${field} is left out for ${targets.join(', ')} by its ${ONLY_FOR_FIELD}`,
          severity: 'warning',
          location: block!.loc,
          suggestion: `Give "${reference}" the same ${ONLY_FOR_FIELD} targets as "${name}".`,
        });
      }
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
    if (!hasTargetLists(ctx.ast)) return;
    for (const block of ctx.ast.blocks.filter(({ name }) => canLimitEntries(name))) {
      for (const [name, entry] of Object.entries(blockEntries(block))) {
        if (name === ONLY_FOR_FIELD && isListOfBlock(ctx, block, entry)) {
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
        checkDropped(ctx, block, label, entry);
        if (!targets) continue;
        checkValue(ctx, block, label, limitedEntryFields(entry)![ONLY_FOR_FIELD]!);
        checkConfigured(ctx, block, name, entry, targets);
      }
    }
    checkReferences(ctx);
  },
};
