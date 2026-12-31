import type { CliServices } from '../services.js';
import { MIGRATED_DIR } from './project-facts.js';

const RULES_PATH = `${MIGRATED_DIR}/project.prs`;
const SOURCES = '# sources: ';

/** The rules of a migration, with the files they came from, so that a later run can compare them. */
export function withSources(content: string, sources: readonly string[]): string {
  return `${SOURCES}${JSON.stringify(sources)}\n${content}`;
}

function sourcesIn(content: string): string[] | undefined {
  const line = content.split('\n', 3).find((text) => text.startsWith(SOURCES));
  if (line === undefined) return undefined;
  try {
    const sources: unknown = JSON.parse(line.slice(SOURCES.length));
    return Array.isArray(sources) ? sources.map(String) : undefined;
  } catch {
    return undefined;
  }
}

/** Name the rules of an earlier migration which are not in this one. */
export async function goneRules(
  sources: readonly string[],
  services: CliServices
): Promise<string[]> {
  if (!services.fs.existsSync(RULES_PATH)) return [];
  const earlier = sourcesIn(await services.fs.readFile(RULES_PATH, 'utf-8'));
  if (earlier === undefined) {
    if (sources.length === 0) return [];
    return [
      `${RULES_PATH} of an earlier migration does not say which rule files it has, and this run ` +
        'writes it again. Compare it with the old one, a rule can be missing.',
    ];
  }
  const gone = earlier.filter((source) => !sources.includes(source));
  if (gone.length === 0) return [];
  const names = gone.join(', ');
  return [
    sources.length === 0
      ? `The rules of ${names} from an earlier migration stay in ${MIGRATED_DIR}, although this ` +
        'run did not find these files. Delete them there if you do not want them.'
      : `The rules of ${names} are no longer in ${MIGRATED_DIR}: an earlier migration had them, ` +
        'and they are not in this run. Run prs migrate again with these files to keep them.',
  ];
}
