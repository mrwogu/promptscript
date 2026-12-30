/** Text edits of packages/core/src/model-profiles.ts for scripts/model-drift.mts. */

import { compareModelVersions } from '../packages/core/src/model-catalog.js';
import {
  displacedProfile,
  formatProfileEntry,
  type ModelDriftCandidate,
} from '../packages/core/src/model-drift.js';
import type { ModelProfile } from '../packages/core/src/types/models.js';

const QUOTED = /'(?:[^'\\]|\\.)*'/g;

/** The call the profile helper for one family starts with. */
function familySignature(provider: string, family: string): string {
  return provider === 'anthropic'
    ? `claude('${family.slice('claude-'.length)}',`
    : `${provider}('${family}',`;
}

function parenDelta(line: string): number {
  const code = line.replaceAll(QUOTED, '').split('//')[0]!;
  return code.split('(').length - code.split(')').length;
}

/** Insert a drafted entry after the last entry of its family. */
export function insertFamilyEntry(
  source: string,
  provider: string,
  family: string,
  entry: string
): string {
  const signature = familySignature(provider, family);
  const lines = source.split('\n');
  const start = lines.findLastIndex((line) => line.trimStart().startsWith(signature));
  if (start < 0) throw new Error(`model-profiles.ts has no entry for family "${family}"`);
  let depth = 0;
  for (let end = start; end < lines.length; end++) {
    depth += parenDelta(lines[end] ?? '');
    if (depth <= 0) {
      lines.splice(end + 1, 0, ...entry.split('\n'));
      return lines.join('\n');
    }
  }
  throw new Error(`no end found for the "${family}" family entry`);
}

/** Give the displaced release a successor field, inline or multiline. */
function addSuccessor(source: string, displaced: ModelProfile, successorId: string): string {
  const signature = familySignature(displaced.provider, displaced.family);
  const lines = source.split('\n');
  const index = lines.findIndex((line) =>
    line.trimStart().startsWith(`${signature} '${displaced.version}'`)
  );
  if (index < 0) throw new Error(`no entry found for ${displaced.id}`);
  const line = lines[index] ?? '';
  const brace = line.indexOf('{');
  if (brace >= 0) {
    lines[index] =
      line.slice(0, brace + 1) + ` successor: '${successorId}',` + line.slice(brace + 1);
    return lines.join('\n');
  }
  const close = line.includes(');') ? line.lastIndexOf(');') : line.lastIndexOf('),');
  if (close < 0) throw new Error(`no fields or parameter list on the ${displaced.id} entry`);
  lines[index] = line.slice(0, close) + `, { successor: '${successorId}' }` + line.slice(close);
  return lines.join('\n');
}

/** The newest known release of the family a candidate belongs to. */
function previousRelease(
  { provider, family }: ModelDriftCandidate,
  profiles: readonly ModelProfile[]
): ModelProfile | undefined {
  return profiles
    .filter((profile) => profile.provider === provider && profile.family === family)
    .sort((a, b) => compareModelVersions(a.version, b.version))
    .at(-1);
}

/** Entry text for a candidate. OpenRouter does not say if a model rejects sampling. */
function draftedEntry(
  candidate: ModelDriftCandidate,
  checkedOn: string,
  rejectsSampling: boolean | undefined
): string {
  const entry = formatProfileEntry(candidate, checkedOn);
  return rejectsSampling === undefined
    ? entry
    : entry.replace('{\n', `{\n    rejectsSampling: ${rejectsSampling},\n`);
}

/** A minimal profile for entries the current run drafted. */
function draftedProfile(
  candidate: ModelDriftCandidate,
  rejectsSampling: boolean | undefined
): ModelProfile {
  return {
    id: candidate.id,
    provider: candidate.provider,
    family: candidate.family,
    version: candidate.version,
    displayName: candidate.displayName,
    apiId: candidate.id,
    aliases: [],
    status: 'current',
    targets: {},
    rejectsSampling,
  };
}

/**
 * Draft new releases into the source, each after the last entry of its
 * family. Several releases of one family form a chain of successors, so
 * they go in by version, and each displaced release counts only once.
 * `rejectsSampling` is copied from the release before the new one.
 */
export function draftReleases(
  source: string,
  candidates: readonly ModelDriftCandidate[],
  profiles: readonly ModelProfile[],
  checkedOn: string
): string {
  const byVersion = [...candidates].sort((a, b) => compareModelVersions(a.version, b.version));
  let known = [...profiles];
  let drafted = source;
  for (const candidate of byVersion) {
    const { provider, family, id } = candidate;
    const rejectsSampling = previousRelease(candidate, known)?.rejectsSampling;
    drafted = insertFamilyEntry(
      drafted,
      provider,
      family,
      draftedEntry(candidate, checkedOn, rejectsSampling)
    );
    const displaced = displacedProfile(candidate, known);
    if (displaced !== undefined) {
      drafted = addSuccessor(drafted, displaced, id);
      known = known.filter((profile) => profile !== displaced);
    }
    known.push(draftedProfile(candidate, rejectsSampling));
  }
  return drafted;
}
