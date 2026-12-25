import type { Value } from './types/index.js';
import { isInternalSkillKey } from './skill-internal-keys.js';
import { normalizePath, skillReferenceSources } from './skill-references.js';
import { isPlainObject } from './utils/index.js';
import { compareCodeUnits } from './utils/canonical-json.js';
import { isParserNode } from './utils/content-nodes.js';
import { extractRegistry } from './utils/source-registry.js';
import { textList } from './utils/text-field.js';

/**
 * Data of the resolver which is compared too: it changes what is written for a skill, or a
 * policy checks the skill against it. The history of `@extend` is not compared, as it names
 * files, which differ between equal definitions. The skill which stays keeps both histories.
 */
const COMPARED_DATA: ReadonlySet<string> = new Set([
  '__outputDir',
  '__rawFrontmatter',
  '__composedFrom',
]);

/** The fields of a skill which name files, relative to the file that lists them. */
export const PATH_FIELDS = ['references', 'scripts'] as const;

/** The files which a path of a skill names, one for each file which lists it. */
export function namedFiles(
  skill: Record<string, unknown>,
  writtenIn: string,
  path: string
): string[] {
  return skillReferenceSources(skill, writtenIn, path).map((source) => {
    const file = source.replaceAll('\\', '/');
    const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '.';
    return normalizePath(path.startsWith('/') ? path : `${folder}/${path}`);
  });
}

/** Without the places of nodes, and with the keys of each map in one order. */
export function comparable(_key: string, value: unknown): unknown {
  if (!isPlainObject(value)) return value;
  // A parameter definition of `SKILL.md` has a place, but is no node of the parser
  const isNode = isParserNode(value) || value['type'] === 'ParamDefinition';
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !(isNode && key === 'loc'))
      .sort(([a], [b]) => compareCodeUnits(a, b))
  );
}

/**
 * The registry folder (`@name`) of the file which defines a skill. The layer-boundary policy
 * checks a skill against it, so skills of two layers are not equal.
 */
function layerOf(skill: Record<string, unknown>, writtenIn: string): string | null {
  const { __baseSource: source } = skill;
  return extractRegistry(typeof source === 'string' ? source : writtenIn);
}

/**
 * What a skill defines, as a string which is equal for equal definitions: the fields of an
 * author, the files which the paths name, the output folder, the composition and the layer of
 * the file. The places of the texts are no part of it.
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
    textList(skill[field]).map((path) => namedFiles(skill, writtenIn, path))
  );
  return JSON.stringify([Object.fromEntries(fields), files, layerOf(skill, writtenIn)], comparable);
}
