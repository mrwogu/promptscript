/** Text edits of packages/core/src/model-profiles.ts for scripts/model-drift.mts. */

const QUOTED = /'(?:[^'\\]|\\.)*'/g;

/** The call the profile helper for one family starts with. */
export function familySignature(provider: string, family: string): string {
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
