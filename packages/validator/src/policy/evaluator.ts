import type {
  PolicyDefinition,
  PolicyViolation,
  LayerBoundaryPolicy,
  PropertyProtectionPolicy,
  RegistryAllowlistPolicy,
  Program,
  Value,
} from '@promptscript/core';
import {
  equalCopies,
  extractRegistry,
  type FileOrigin,
  type OriginRecord,
} from '@promptscript/core';
import { minimatch } from 'minimatch';
import { blockEntries } from '../rules/skill-fields.js';
import {
  isFromRegistry,
  originLabel,
  patternNames,
  policyOrigins,
  virtualOrigins,
  type AddressMatch,
  type PolicyOrigins,
} from './registry-match.js';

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
 * Whether a file matches a `targetPattern`. A pattern which is a registry or ends with `/*`
 * covers all folders below it: `@core` and `@core/*` are `@core/**`.
 */
function matchesPattern(
  file: string,
  pattern: string,
  origins: PolicyOrigins,
  match: AddressMatch
): boolean {
  const origin = origins.of(file);
  const groups = origin ? patternNames(origin, origins.scope, match) : [[file]];
  const named = withoutExtension(pattern);
  const glob = named.includes('/') ? named.replace(/\/\*$/, '/**') : `${named}/**`;
  return groups.some((names) =>
    names.every((name) => minimatch(withoutExtension(name), glob, { dot: true }))
  );
}

/** Whether a file of a registry, as a resolver read it, is one the pattern accepts. */
function isRegistryTarget(file: string, pattern: string, origins: PolicyOrigins): boolean {
  const origin = origins.of(file);
  return (
    origin !== undefined &&
    origin.kind !== 'local' &&
    matchesPattern(file, pattern, origins, 'every')
  );
}

/** The layers a file may come from, by any address it may have. */
function layersOf(
  origin: FileOrigin | undefined,
  policy: LayerBoundaryPolicy,
  origins: PolicyOrigins
): string[] {
  if (!origin) return [];
  return policy.layers.filter((layer) => isFromRegistry(origin, layer, origins.scope, 'some'));
}

/** How far apart two sets of layers can be. */
function layerDistance(
  policy: LayerBoundaryPolicy,
  sources: readonly string[],
  targets: readonly string[]
): { distance: number; source: string; target: string } {
  let furthest = { distance: 0, source: sources[0]!, target: sources[0]! };
  for (const source of sources) {
    for (const target of targets) {
      const distance = Math.abs(policy.layers.indexOf(source) - policy.layers.indexOf(target));
      if (distance > furthest.distance) furthest = { distance, source, target };
    }
  }
  return furthest;
}

/**
 * Why a change breaks a layer boundary, or undefined when it does not. A change of a local
 * file, or of a registry the policy does not name, has no layer.
 */
function boundaryBreach(
  policy: LayerBoundaryPolicy,
  source: string,
  baseSource: string | null,
  origins: PolicyOrigins
): string | undefined {
  const origin = origins.of(source);
  if (origin?.kind === 'local') return undefined;
  if (!origin) return `by a file of unknown origin '${source}'`;
  const sources = layersOf(origin, policy, origins);
  if (sources.length === 0) return undefined;
  if (!sources.some((layer) => isFromRegistry(origin, layer, origins.scope))) {
    return `by '${originLabel(origin)}', which is not certainly '${sources.join("' or '")}'`;
  }
  const base = baseSource === null ? undefined : origins.of(baseSource);
  if (baseSource !== null && !base) {
    return `by '${originLabel(origin)}' in a skill of unknown origin '${baseSource}'`;
  }
  const maxDistance = policy.maxDistance ?? 1;
  const furthest = layerDistance(policy, sources, layersOf(base, policy, origins));
  if (furthest.distance <= maxDistance) return undefined;
  return `by '${furthest.source}' which is ${furthest.distance} layer(s) away from '${furthest.target}' (max allowed: ${maxDistance})`;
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
  baseSource: string | null,
  origins: PolicyOrigins
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];

  for (const entry of getLayerTrace(skill)) {
    const breach = boundaryBreach(policy, entry.source, baseSource, origins);
    if (breach === undefined) continue;
    violations.push({
      policyName: policy.name,
      kind: policy.kind,
      severity: policy.severity,
      message: `Skill '${skillName}' property '${entry.property}' was overridden ${breach}`,
      suggestion: `Ensure overrides come from adjacent layers. Allowed distance is ${policy.maxDistance ?? 1}.`,
      source: entry.source,
    });
  }

  return violations;
}

function evaluatePropertyProtection(
  policy: PropertyProtectionPolicy,
  skillName: string,
  skill: Record<string, unknown>,
  origins: PolicyOrigins
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];
  const trace = getLayerTrace(skill);
  if (trace.length === 0) return violations;

  // With a targetPattern, the policy protects the skills which a matching file defines, and
  // matching files of a registry can change them. A file of unknown origin may match
  const { targetPattern } = policy;
  if (
    targetPattern !== undefined &&
    !definingFiles(skill).some(
      (file) => !origins.of(file) || matchesPattern(file, targetPattern, origins, 'some')
    )
  ) {
    return violations;
  }
  const isExempt = (file: string): boolean =>
    targetPattern !== undefined && isRegistryTarget(file, targetPattern, origins);

  const protectedSet = new Set(policy.properties);

  for (const entry of trace) {
    if (protectedSet.has(entry.property) && !isExempt(entry.source)) {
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
  skill: Record<string, unknown>,
  origins: PolicyOrigins
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];

  for (const entry of getLayerTrace(skill)) {
    const origin = origins.of(entry.source);
    if (origin?.kind === 'local') continue;
    if (origin && policy.allowed.some((name) => isFromRegistry(origin, name, origins.scope))) {
      continue;
    }
    const from = origin
      ? `registry '${originLabel(origin)}' which is not in the allowed list`
      : `a file of unknown origin '${entry.source}', which no allowed list covers,`;
    violations.push({
      policyName: policy.name,
      kind: policy.kind,
      severity: policy.severity,
      message: `Skill '${skillName}' was modified by ${from} of policy '${policy.name}'`,
      suggestion: `Only these registries may contribute overrides: ${policy.allowed.join(', ')}.`,
      source: entry.source,
    });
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
 * @param record   - Where each file comes from, as the resolver recorded it
 * @returns Array of policy violations (empty when compliant)
 */
export function evaluatePolicies(
  policies: PolicyDefinition[],
  ast: Program,
  record: OriginRecord = virtualOrigins()
): PolicyViolation[] {
  if (policies.length === 0) return [];

  const skillsBlock = ast.blocks.find((b) => b.name === 'skills');
  const skills = blockEntries(skillsBlock);
  const violations: PolicyViolation[] = [];

  for (const [skillName, skillValue] of Object.entries(skills)) {
    if (!isRecord(skillValue)) continue;

    const skill: Record<string, unknown> = skillValue;
    const baseSource = typeof skill['__baseSource'] === 'string' ? skill['__baseSource'] : null;

    for (const policy of policies) {
      const origins = policyOrigins(policy, record);
      switch (policy.kind) {
        case 'layer-boundary':
          violations.push(...evaluateLayerBoundary(policy, skillName, skill, baseSource, origins));
          break;
        case 'property-protection':
          violations.push(...evaluatePropertyProtection(policy, skillName, skill, origins));
          break;
        case 'registry-allowlist':
          violations.push(...evaluateRegistryAllowlist(policy, skillName, skill, origins));
          break;
      }
    }
  }

  return violations;
}
