import type { Value } from './types/index.js';
import { isInternalSkillKey } from './skill-internal-keys.js';
import { normalizePath, skillReferenceSources } from './skill-references.js';
import { isPlainObject } from './utils/index.js';
import { compareCodeUnits } from './utils/canonical-json.js';
import { isParserNode } from './utils/content-nodes.js';
import { textList } from './utils/text-field.js';

/** Data of the resolver which changes what is written for a skill, so it is compared too. */
const COMPARED_DATA: ReadonlySet<string> = new Set(['__outputDir', '__rawFrontmatter']);

/** The fields of a skill which name files, relative to the file that lists them. */
const PATH_FIELDS = ['references', 'scripts'] as const;

/** The file which a path of a skill names. */
function namedFile(skill: Record<string, unknown>, writtenIn: string, path: string): string {
  const [source = ''] = skillReferenceSources(skill, writtenIn, path);
  const file = source.replaceAll('\\', '/');
  const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '.';
  return normalizePath(path.startsWith('/') ? path : `${folder}/${path}`);
}

/** Without the places of nodes, and with the keys of each map in one order. */
function comparable(_key: string, value: unknown): unknown {
  if (!isPlainObject(value)) return value;
  const isNode = isParserNode(value);
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !(isNode && key === 'loc'))
      .sort(([a], [b]) => compareCodeUnits(a, b))
  );
}

/**
 * What a skill defines, as a string which is equal for equal definitions: the fields of an
 * author, the files which the paths name and the output folder. The file of the definition
 * and the places of its texts are no part of it.
 *
 * @param skill - A skill of a `@skills` block
 * @param writtenIn - File which writes the skill, for a skill without a record of it
 *
 * @internal Used by the resolver for @use imports.
 */
export function skillDefinition(skill: Value | undefined, writtenIn: string): string {
  if (!isPlainObject(skill) || isParserNode(skill)) return JSON.stringify(skill, comparable);
  const fields = Object.entries(skill).filter(
    ([key]) => !isInternalSkillKey(key) || COMPARED_DATA.has(key)
  );
  const files = PATH_FIELDS.map((field) =>
    textList(skill[field]).map((path) => namedFile(skill, writtenIn, path))
  );
  return JSON.stringify([Object.fromEntries(fields), files], comparable);
}
