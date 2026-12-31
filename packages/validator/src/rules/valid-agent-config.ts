import type { ValidationRule } from '../types.js';
import {
  isKnownTarget,
  plainName,
  plainWord,
  quoteShown,
  splitToolList,
  textField,
  toolListItem,
  type Value,
  isParserNode,
} from '@promptscript/core';
import { blockEntries } from './skill-fields.js';
import { aboutValue } from './placeholder.js';

function isPlainObject(value: Value): value is Record<string, Value> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !isParserNode(value)
  );
}

/** Valid reasoningEffort values (union of Factory and Codex accepted values). */
const VALID_REASONING_EFFORT = new Set(['low', 'medium', 'high']);

/** Levels of a `targets.codex` override, from the Codex agent contract. */
const CODEX_REASONING_EFFORT = new Set([
  'ultra',
  'max',
  'xhigh',
  'high',
  'medium',
  'low',
  'minimal',
  'none',
]);

/** Targets that leave an empty `tools` list out and have no documented way to write it. */
const NO_EMPTY_TOOLS = new Set(['claude', 'grok', 'factory']);

/** Valid sandboxMode values (fixture-confirmed from Codex agent TOML). */
const VALID_SANDBOX_MODE = new Set(['read-only', 'workspace-write', 'danger-full-access']);

/** Agent fields that hold tool names. */
const TOOL_FIELDS = ['tools', 'disallowedTools'] as const;

/** A parameter that nothing bound, as `textField` prints it. */
const UNBOUND = /^\{\{[^{}]*\}\}$/;

function isName(name: string | undefined): name is string {
  return name !== undefined && name !== '' && !UNBOUND.test(name);
}

/** The longest item which a message repeats by its text. */
const MAX_SHOWN_ITEM_LENGTH = 60;

/**
 * The first item that names several tools, by its text when that is short and has only plain
 * names, otherwise by its position.
 */
function itemWithSeveralNames(value: Value): { shown: string; text: string } | undefined {
  if (!Array.isArray(value)) return undefined;
  const texts = value.map((item) => textField(item) ?? '');
  const index = texts.findIndex(
    (item) => splitToolList(item).length > 1 && toolListItem(item) === undefined
  );
  if (index < 0) return undefined;
  const text = texts[index]!;
  const names = splitToolList(text);
  const isShown =
    text.length <= MAX_SHOWN_ITEM_LENGTH &&
    names.length <= 3 &&
    names.every((name) => plainName(name) !== undefined);
  return { shown: isShown ? JSON.stringify(text) : `${index + 1}`, text };
}

/**
 * Whether every item of a list, or a string, names a tool. An empty list is
 * accepted here, {@link checkScopedFields} rejects it in some target overrides.
 */
function namesTools(value: Value): boolean {
  if (Array.isArray(value)) {
    return value.every((item) => isName(toolListItem(textField(item) ?? '')));
  }
  const names = splitToolList(textField(value) ?? '');
  return names.length > 0 && names.every(isName);
}

/** The agent itself, without a target, and its target overrides. */
function agentScopes(
  agent: Record<string, Value>
): Array<[string | undefined, Record<string, Value>]> {
  const scopes: Array<[string | undefined, Record<string, Value>]> = [[undefined, agent]];
  const overrides = agent['targets'];
  if (overrides === undefined || !isPlainObject(overrides)) return scopes;
  for (const [target, fields] of Object.entries(overrides)) {
    if (isPlainObject(fields)) scopes.push([target, fields]);
  }
  return scopes;
}

type Report = (message: string, suggestion?: string, about?: ReturnType<typeof aboutValue>) => void;

/** Report a field that has to hold one of the valid values. */
function checkChoice(
  label: string,
  value: Value | undefined,
  valid: ReadonlySet<string>,
  report: Report
): void {
  if (value === undefined) return;
  const text = textField(value);
  if (text === undefined) {
    report(`${label} must be a string`);
  } else if (!valid.has(text)) {
    const word = plainWord(text);
    report(
      `invalid ${label}${quoteShown(word)}`,
      `Valid values: ${[...valid].join(', ')}`,
      aboutValue(text)
    );
  }
}

/** The levels for a scope. Undefined when its target does not write the field. */
function reasoningLevels(target: string | undefined): ReadonlySet<string> | undefined {
  if (target === 'codex') return CODEX_REASONING_EFFORT;
  return target === undefined || target === 'factory' ? VALID_REASONING_EFFORT : undefined;
}

/**
 * A tool list that names nothing is left out by most targets, which leaves every
 * tool open, so it is reported.
 */
function checkToolLists(
  target: string | undefined,
  prefix: string,
  fields: Record<string, Value>,
  report: Report
): void {
  for (const field of TOOL_FIELDS) {
    const value = fields[field];
    if (value === undefined || namesTools(value)) continue;
    const item = itemWithSeveralNames(value);
    report(
      item === undefined
        ? `${prefix}${field} must name its tools`
        : `${prefix}${field} item ${item.shown} must name one tool`,
      'Write a list such as ["Read", "Grep"], or leave the field out.',
      aboutValue(item?.text)
    );
  }
  const tools = fields['tools'];
  if (target && NO_EMPTY_TOOLS.has(target) && Array.isArray(tools) && tools.length === 0) {
    report(
      `${prefix}tools can not be empty, ${target} would give the agent every tool`,
      `Name the tools, or leave the agent out with excludeAgents for ${target}.`
    );
  }
}

/** Check the fields that an override may also set. */
function checkScopedFields(agent: Record<string, Value>, report: Report): void {
  for (const [target, fields] of agentScopes(agent)) {
    const prefix = target === undefined ? '' : `targets.${target}.`;
    const levels = reasoningLevels(target);
    if (levels) {
      checkChoice(`${prefix}reasoningEffort`, fields['reasoningEffort'], levels, report);
    }
    if (target === undefined || target === 'codex') {
      checkChoice(`${prefix}sandboxMode`, fields['sandboxMode'], VALID_SANDBOX_MODE, report);
    }
    checkToolLists(target, prefix, fields, report);
  }
}

/**
 * PS033: Valid agent configuration fields.
 *
 * Validates portable and target-specific agent properties in the @agents
 * block. Checks:
 * - `reasoningEffort` values against the fixture-confirmed enum
 * - `sandboxMode` values against Codex fixture-confirmed values
 * - `nicknameCandidates` as a non-empty unique string array
 * - `tools` and `disallowedTools` that name their tools
 * - `targets` as an object of per-target field objects with known target names
 * - Rejects `modelReasoningEffort` (duplicate of `reasoningEffort`)
 * - Rejects `developerInstructions` (use `content` instead)
 * - Rejects generic agent `mode` (not portable)
 */
export const validAgentConfig: ValidationRule = {
  id: 'PS033',
  name: 'valid-agent-config',
  description: 'Agent fields must match portable and target-specific schemas',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    const agentsBlock = ctx.ast.blocks.find((b) => b.name === 'agents');
    const agents = blockEntries(agentsBlock);
    if (!agentsBlock) return;

    for (const [agentName, agentValue] of Object.entries(agents)) {
      if (typeof agentValue !== 'object' || agentValue === null || Array.isArray(agentValue))
        continue;

      const agent = agentValue as Record<string, Value>;

      checkScopedFields(agent, (message, suggestion, about) =>
        ctx.report({
          ...about,
          message: `Agent "${agentName}": ${message}`,
          location: agentsBlock.loc,
          suggestion,
          severity: 'error',
        })
      );

      // Validate nicknameCandidates
      const nicknameCandidates = agent['nicknameCandidates'];
      if (nicknameCandidates !== undefined) {
        if (!Array.isArray(nicknameCandidates)) {
          ctx.report({
            message: `Agent "${agentName}": nicknameCandidates must be an array`,
            location: agentsBlock.loc,
            severity: 'error',
          });
        } else if (nicknameCandidates.length === 0) {
          ctx.report({
            message: `Agent "${agentName}": nicknameCandidates must not be empty`,
            location: agentsBlock.loc,
            severity: 'error',
          });
        } else if (nicknameCandidates.some((item) => textField(item)?.trim() === '')) {
          ctx.report({
            message: `Agent "${agentName}": nicknameCandidates can not hold an empty name`,
            location: agentsBlock.loc,
            severity: 'error',
          });
        } else {
          const seen = new Set<string>();
          for (const item of nicknameCandidates) {
            const candidate = textField(item);
            if (candidate === undefined || UNBOUND.test(candidate)) {
              ctx.report({
                message: `Agent "${agentName}": nicknameCandidates must contain only strings`,
                location: agentsBlock.loc,
                severity: 'error',
              });
              break;
            }
            if (seen.has(candidate)) {
              const word = plainWord(candidate);
              ctx.report({
                ...aboutValue(candidate),
                message: `Agent "${agentName}": duplicate nicknameCandidate${quoteShown(word)}`,
                location: agentsBlock.loc,
                severity: 'error',
              });
            }
            seen.add(candidate);
          }
        }
      }

      // Reject forbidden fields
      if (agent['modelReasoningEffort'] !== undefined) {
        ctx.report({
          message: `Agent "${agentName}": modelReasoningEffort is not a portable field, use reasoningEffort instead`,
          location: agentsBlock.loc,
          severity: 'error',
        });
      }

      if (agent['developerInstructions'] !== undefined) {
        ctx.report({
          message: `Agent "${agentName}": developerInstructions is not a portable field, use content instead`,
          location: agentsBlock.loc,
          severity: 'error',
        });
      }

      // Validate per-target overrides
      const targets = agent['targets'];
      if (targets !== undefined) {
        if (!isPlainObject(targets)) {
          ctx.report({
            message: `Agent "${agentName}": targets must be an object of per-target fields`,
            location: agentsBlock.loc,
            severity: 'error',
          });
        } else {
          for (const [target, override] of Object.entries(targets)) {
            if (!isKnownTarget(target)) {
              ctx.report({
                message: `Agent "${agentName}": unknown target "${target}" in targets`,
                location: agentsBlock.loc,
                suggestion:
                  'Use a target name from promptscript.yaml, for example claude or factory.',
              });
            }
            if (!isPlainObject(override)) {
              ctx.report({
                message: `Agent "${agentName}": targets.${target} must be an object of agent fields`,
                location: agentsBlock.loc,
                severity: 'error',
              });
            } else if (override['targets'] !== undefined) {
              ctx.report({
                message: `Agent "${agentName}": targets.${target} can not contain targets`,
                location: agentsBlock.loc,
                severity: 'error',
              });
            }
          }
        }
      }

      if (agent['mode'] !== undefined) {
        ctx.report({
          message: `Agent "${agentName}": generic agent mode is not portable, use sandboxMode for Codex sandbox settings`,
          location: agentsBlock.loc,
          severity: 'error',
        });
      }
    }
  },
};
