import type {
  PolicyDefinition,
  PolicyViolation,
  LayerBoundaryPolicy,
  PropertyProtectionPolicy,
  RegistryAllowlistPolicy,
  Program,
  FileOrigin,
  OriginRecord,
} from '@promptscript/core';
import { definitionBases, trimSlashes } from '@promptscript/core';
import { braceExpand, minimatch } from 'minimatch';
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

export { extractRegistry } from '@promptscript/core';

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
  /** Bases of the definitions the change was made to. Without them it changes every one */
  bases?: string[];
  /** An argument which the line of `source` gives to a parameter of the template */
  argument?: boolean;
  /** No change for a skill which only the project defines */
  ownText?: boolean;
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
  origin: FileOrigin,
  pattern: string,
  origins: PolicyOrigins,
  match: AddressMatch
): boolean {
  const groups = patternNames(origin, origins.scope, match);
  const globs = braceExpand(pattern).map(globOf);
  return globs.some((glob) =>
    groups.some((names) =>
      names.every((name) => minimatch(withoutExtension(name), glob, { dot: true }))
    )
  );
}

/** A pattern without braces, as the glob which the names of a file match. */
function globOf(pattern: string): string {
  const named = withoutExtension(trimSlashes(pattern, 'end'));
  return named.includes('/') ? named.replace(/\/\*$/, '/**') : `${named}/**`;
}

/** Whether a file of a registry, as a resolver read it, is one the pattern accepts. */
function isRegistryTarget(file: string, pattern: string, origins: PolicyOrigins): boolean {
  const origin = origins.of(file);
  return (
    origin !== undefined &&
    origin.kind !== 'local' &&
    matchesPattern(origin, pattern, origins, 'every')
  );
}

/** The layers a file may come from, by any address it may have. */
function layersOf(
  origin: FileOrigin,
  policy: LayerBoundaryPolicy,
  origins: PolicyOrigins
): string[] {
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
  bases: readonly string[],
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
  const known = bases.map((base) => origins.of(base)).filter((base) => base !== undefined);
  const unknown = bases.find((base) => !origins.of(base));
  if (unknown !== undefined) {
    return `by '${originLabel(origin)}' in a skill of unknown origin '${unknown}'`;
  }
  const maxDistance = policy.maxDistance ?? 1;
  const targets = known.flatMap((base) => layersOf(base, policy, origins));
  const furthest = layerDistance(policy, sources, targets);
  if (furthest.distance <= maxDistance) return undefined;
  return `by '${furthest.source}' which is ${furthest.distance} layer(s) away from '${furthest.target}' (max allowed: ${maxDistance})`;
}

/**
 * The files which define a skill: the base of each definition, so the order of `@use` does
 * not decide, and the ones of the phases it is composed of.
 */
function definingFiles(skill: Record<string, unknown>): string[] {
  return [...definitionBases(skill), ...getComposedFrom(skill).map(({ source }) => source)];
}

function evaluateLayerBoundary(
  policy: LayerBoundaryPolicy,
  skillName: string,
  skill: Record<string, unknown>,
  origins: PolicyOrigins
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];

  for (const entry of getLayerTrace(skill)) {
    const bases = entry.bases?.length ? entry.bases : definitionBases(skill);
    const breach = boundaryBreach(policy, entry.source, bases, origins);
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
  const isProtected = (file: string): boolean => {
    const origin = origins.of(file);
    return (
      targetPattern === undefined ||
      !origin ||
      matchesPattern(origin, targetPattern, origins, 'some')
    );
  };
  // A change carried from a sub-skill names the definition it was made to
  const defining = [...definingFiles(skill), ...trace.flatMap((entry) => entry.bases ?? [])];
  if (targetPattern !== undefined && !defining.some(isProtected)) return violations;
  const phases = getComposedFrom(skill).map(({ source }) => source);
  const isExempt = (file: string): boolean =>
    targetPattern !== undefined && isRegistryTarget(file, targetPattern, origins);
  // The project gives an argument only where the template asks for one
  const isOwnArgument = (entry: LayerTraceEntry): boolean =>
    !!entry.argument && origins.of(entry.source)?.kind === 'local';
  // A SKILL.md or a phase of a skill which only the project defines is its text, not a change
  const isOwnText = (entry: LayerTraceEntry): boolean =>
    !!entry.ownText && !!entry.bases?.every((base) => origins.of(base)?.kind === 'local');

  const protectedSet = new Set(policy.properties);

  for (const entry of trace) {
    // A change made to one of several definitions counts when that one is protected
    const changesProtected = !entry.bases?.length || [...entry.bases, ...phases].some(isProtected);
    if (
      !protectedSet.has(entry.property) ||
      !changesProtected ||
      isOwnArgument(entry) ||
      isOwnText(entry)
    )
      continue;
    if (!isExempt(entry.source)) {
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

    for (const policy of policies) {
      const origins = policyOrigins(policy, record);
      switch (policy.kind) {
        case 'layer-boundary':
          violations.push(...evaluateLayerBoundary(policy, skillName, skill, origins));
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
