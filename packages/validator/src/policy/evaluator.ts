import type {
  PolicyDefinition,
  PolicyViolation,
  LayerBoundaryPolicy,
  PropertyProtectionPolicy,
  RegistryAllowlistPolicy,
  Program,
  Value,
} from '@promptscript/core';
import { equalCopies, extractRegistry } from '@promptscript/core';
import { minimatch } from 'minimatch';
import { blockEntries } from '../rules/skill-fields.js';

export { extractRegistry };

// ============================================================
// Internal type guards
// ============================================================

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ============================================================
// Layer trace types
// ============================================================

interface LayerTraceEntry {
  property: string;
  source: string;
  strategy: string;
  action: string;
}

/** The record of a phase of a composed skill. Its source is the one field a policy reads. */
interface ComposedFromEntry {
  source: string;
}

function isLayerTraceEntry(value: unknown): value is LayerTraceEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value['property'] === 'string' &&
    typeof value['source'] === 'string' &&
    typeof value['strategy'] === 'string' &&
    typeof value['action'] === 'string'
  );
}

function isComposedFromEntry(value: unknown): value is ComposedFromEntry {
  if (!isRecord(value)) return false;
  return typeof value['source'] === 'string';
}

function getLayerTrace(skill: Record<string, unknown>): LayerTraceEntry[] {
  const raw = skill['__layerTrace'];
  if (!Array.isArray(raw)) return [];
  return raw.filter(isLayerTraceEntry);
}

function getComposedFrom(skill: Record<string, unknown>): ComposedFromEntry[] {
  const raw = skill['__composedFrom'];
  if (!Array.isArray(raw)) return [];
  return raw.filter(isComposedFromEntry);
}

// ============================================================
// Helpers
// ============================================================

function withoutExtension(path: string): string {
  return path.replace(/(?:\/SKILL)?\.(?:prs|md)$/, '');
}

/**
 * The path of a file from its registry folder (`@name`), without the extension. A skill folder
 * is named without its `SKILL.md`. Null for a file without a registry folder.
 */
function registryPath(source: string): string | null {
  const registry = extractRegistry(source);
  if (registry === null) return null;
  const path = source.replaceAll('\\', '/');
  const start = path.startsWith('@') ? 0 : path.indexOf(`/${registry}/`) + 1;
  return withoutExtension(path.slice(start));
}

/**
 * Whether a file matches a `targetPattern`. A pattern which is a registry or ends with `/*`
 * covers all folders below it: `@core` and `@core/*` are `@core/**`.
 */
function matchesPattern(source: string, pattern: string): boolean {
  const path = registryPath(source);
  if (path === null) return false;
  const named = withoutExtension(pattern);
  const glob = named.includes('/') ? named.replace(/\/\*$/, '/**') : `${named}/**`;
  return minimatch(path, glob, { dot: true });
}

/**
 * The files which define a skill: its own, the ones of the phases it is composed of, and the
 * ones of equal definitions, so the order of `@use` does not decide.
 */
function definingFiles(skill: Record<string, unknown>): string[] {
  const base = skill['__baseSource'];
  return [
    ...(typeof base === 'string' ? [base] : []),
    ...getComposedFrom(skill).map(({ source }) => source),
    ...equalCopies(skill as Value).flatMap(({ places }) => places.map(({ file }) => file)),
  ];
}

// ============================================================
// Per-policy evaluators
// ============================================================

function evaluateLayerBoundary(
  policy: LayerBoundaryPolicy,
  skillName: string,
  skill: Record<string, unknown>,
  baseSource: string | null
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];
  const trace = getLayerTrace(skill);
  if (trace.length === 0) return violations;

  const baseRegistry = baseSource !== null ? extractRegistry(baseSource) : null;

  const maxDistance = policy.maxDistance ?? 1;

  for (const entry of trace) {
    const sourceRegistry = extractRegistry(entry.source);
    if (sourceRegistry === null) continue;

    const targetRegistry = baseRegistry ?? sourceRegistry;

    const sourceIdx = policy.layers.indexOf(sourceRegistry);
    const targetIdx = policy.layers.indexOf(targetRegistry);

    if (sourceIdx === -1 || targetIdx === -1) continue;

    const distance = Math.abs(sourceIdx - targetIdx);
    if (distance > maxDistance) {
      violations.push({
        policyName: policy.name,
        kind: policy.kind,
        severity: policy.severity,
        message: `Skill '${skillName}' property '${entry.property}' was overridden by '${sourceRegistry}' which is ${distance} layer(s) away from '${targetRegistry}' (max allowed: ${maxDistance})`,
        suggestion: `Ensure overrides come from adjacent layers. Allowed distance is ${maxDistance}.`,
        source: entry.source,
      });
    }
  }

  return violations;
}

function evaluatePropertyProtection(
  policy: PropertyProtectionPolicy,
  skillName: string,
  skill: Record<string, unknown>
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];
  const trace = getLayerTrace(skill);
  if (trace.length === 0) return violations;

  // With a targetPattern, the policy protects the skills which a matching file defines, and
  // those files can change them
  const { targetPattern } = policy;
  const isTarget = (file: string): boolean =>
    targetPattern !== undefined && matchesPattern(file, targetPattern);
  if (targetPattern !== undefined && !definingFiles(skill).some(isTarget)) return violations;

  const protectedSet = new Set(policy.properties);

  for (const entry of trace) {
    if (protectedSet.has(entry.property) && !isTarget(entry.source)) {
      violations.push({
        policyName: policy.name,
        kind: policy.kind,
        severity: policy.severity,
        message: `Skill '${skillName}' has a protected property '${entry.property}' that was overridden by '${entry.source}'`,
        suggestion: `Property '${entry.property}' is protected and must not be overridden by downstream layers.`,
        source: entry.source,
      });
    }
  }

  return violations;
}

function evaluateRegistryAllowlist(
  policy: RegistryAllowlistPolicy,
  skillName: string,
  skill: Record<string, unknown>
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];
  const trace = getLayerTrace(skill);
  if (trace.length === 0) return violations;

  const allowedSet = new Set(policy.allowed);

  for (const entry of trace) {
    const sourceRegistry = extractRegistry(entry.source);
    if (sourceRegistry === null) continue;
    if (!allowedSet.has(sourceRegistry)) {
      violations.push({
        policyName: policy.name,
        kind: policy.kind,
        severity: policy.severity,
        message: `Skill '${skillName}' was modified by registry '${sourceRegistry}' which is not in the allowed list`,
        suggestion: `Only these registries may contribute overrides: ${policy.allowed.join(', ')}.`,
        source: entry.source,
      });
    }
  }

  return violations;
}

// ============================================================
// Main evaluator
// ============================================================

/**
 * Evaluate a list of policy definitions against a resolved AST.
 *
 * Finds the `@skills` block, iterates each skill, and runs every policy
 * against the relevant metadata. Returns all violations collected across
 * all skills and all policies.
 *
 * @param policies - Parsed policy definitions
 * @param ast      - Resolved program AST
 * @returns Array of policy violations (empty when compliant)
 */
export function evaluatePolicies(policies: PolicyDefinition[], ast: Program): PolicyViolation[] {
  if (policies.length === 0) return [];

  const skillsBlock = ast.blocks.find((b) => b.name === 'skills');
  const skills = blockEntries(skillsBlock);
  const violations: PolicyViolation[] = [];

  for (const [skillName, skillValue] of Object.entries(skills)) {
    if (!isRecord(skillValue)) continue;

    const skill: Record<string, unknown> = skillValue;
    const baseSource = typeof skill['__baseSource'] === 'string' ? skill['__baseSource'] : null;

    for (const policy of policies) {
      switch (policy.kind) {
        case 'layer-boundary':
          violations.push(...evaluateLayerBoundary(policy, skillName, skill, baseSource));
          break;
        case 'property-protection':
          violations.push(...evaluatePropertyProtection(policy, skillName, skill));
          break;
        case 'registry-allowlist':
          violations.push(...evaluateRegistryAllowlist(policy, skillName, skill));
          break;
      }
    }
  }

  return violations;
}
