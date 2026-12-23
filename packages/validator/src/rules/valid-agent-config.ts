import type { ValidationRule } from '../types.js';
import { isKnownTarget, splitToolList, textField, type Value } from '@promptscript/core';

function isPlainObject(value: Value): value is Record<string, Value> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { type?: unknown }).type === undefined
  );
}

/** Valid reasoningEffort values (union of Factory and Codex accepted values). */
const VALID_REASONING_EFFORT = new Set(['low', 'medium', 'high']);

/** Valid sandboxMode values (fixture-confirmed from Codex agent TOML). */
const VALID_SANDBOX_MODE = new Set(['read-only', 'workspace-write', 'danger-full-access']);

/** Agent fields that hold tool names. */
const TOOL_FIELDS = ['tools', 'disallowedTools'] as const;

/** A parameter that nothing bound, as `textField` prints it. */
const UNBOUND = /^\{\{[^{}]*\}\}$/;

function isName(name: string | undefined): boolean {
  return name !== undefined && name !== '' && !UNBOUND.test(name);
}

/** Whether every item of a list, or a string, names a tool. */
function namesTools(value: Value, mayBeEmpty: boolean): boolean {
  if (Array.isArray(value)) {
    return (mayBeEmpty || value.length > 0) && value.every((item) => isName(textField(item)));
  }
  const names = splitToolList(textField(value) ?? '');
  return names.length > 0 && names.every(isName);
}

/**
 * A tool list that names nothing is left out by most targets, which leaves every
 * tool open, so it is reported. An empty deny list denies nothing, and GitHub
 * Copilot reads an empty `tools` list as no tools.
 */
function reportToolLists(
  agentName: string,
  agent: Record<string, Value>,
  report: (message: string) => void
): void {
  const overrides = agent['targets'];
  const scopes: Array<[string, Value]> = [['', agent]];
  if (overrides !== undefined && isPlainObject(overrides)) {
    for (const [target, fields] of Object.entries(overrides)) {
      scopes.push([`targets.${target}.`, fields]);
    }
  }
  for (const [prefix, fields] of scopes) {
    if (!isPlainObject(fields)) continue;
    for (const field of TOOL_FIELDS) {
      const value = fields[field];
      const mayBeEmpty = field === 'disallowedTools' || prefix === 'targets.github.';
      if (value !== undefined && !namesTools(value, mayBeEmpty)) {
        report(`Agent "${agentName}": ${prefix}${field} must name its tools`);
      }
    }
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
    if (!agentsBlock || agentsBlock.content.type !== 'ObjectContent') return;

    for (const [agentName, agentValue] of Object.entries(agentsBlock.content.properties)) {
      if (typeof agentValue !== 'object' || agentValue === null || Array.isArray(agentValue))
        continue;

      const agent = agentValue as Record<string, Value>;

      // Validate reasoningEffort
      const reasoningEffort = agent['reasoningEffort'];
      if (reasoningEffort !== undefined) {
        const text = textField(reasoningEffort);
        if (text === undefined) {
          ctx.report({
            message: `Agent "${agentName}": reasoningEffort must be a string`,
            location: agentsBlock.loc,
            severity: 'error',
          });
        } else if (!VALID_REASONING_EFFORT.has(text)) {
          ctx.report({
            message: `Agent "${agentName}": invalid reasoningEffort "${text}"`,
            location: agentsBlock.loc,
            suggestion: `Valid values: ${[...VALID_REASONING_EFFORT].join(', ')}`,
            severity: 'error',
          });
        }
      }

      // Validate sandboxMode
      const sandboxMode = agent['sandboxMode'];
      if (sandboxMode !== undefined) {
        const text = textField(sandboxMode);
        if (text === undefined) {
          ctx.report({
            message: `Agent "${agentName}": sandboxMode must be a string`,
            location: agentsBlock.loc,
            severity: 'error',
          });
        } else if (!VALID_SANDBOX_MODE.has(text)) {
          ctx.report({
            message: `Agent "${agentName}": invalid sandboxMode "${text}"`,
            location: agentsBlock.loc,
            suggestion: `Valid values: ${[...VALID_SANDBOX_MODE].join(', ')}`,
            severity: 'error',
          });
        }
      }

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
              ctx.report({
                message: `Agent "${agentName}": duplicate nicknameCandidate "${candidate}"`,
                location: agentsBlock.loc,
                severity: 'error',
              });
            }
            seen.add(candidate);
          }
        }
      }

      reportToolLists(agentName, agent, (message) =>
        ctx.report({
          message,
          location: agentsBlock.loc,
          suggestion: 'Write a list such as ["Read", "Grep"], or leave the field out.',
          severity: 'error',
        })
      );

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
