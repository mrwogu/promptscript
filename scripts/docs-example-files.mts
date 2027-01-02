// Examples which need a second file, shared by the playground links and the docs check.

import { posix } from 'node:path';
import { getInlineUses, splitImportVersion } from '../packages/core/src/index.js';
import { parse } from '../packages/parser/src/index.js';
import { CODE_BLOCK_REGEX } from './docs-fences.mjs';

/**
 * Placed right before a fence: the fence is this file for every other example
 * of the page, for example `<!-- playground-link-file: base.prs -->`.
 */
const FILE_MARKER_REGEX = /<!-- playground-link-file: (\S+) -->$/;

/** A `{{name}}` which got no value. A dotted name is a runtime slot and stays. */
const UNBOUND_NAME_REGEX = /(?<!\\)\{\{([A-Za-z_]\w*)\}\}/g;

/** File name which the marker before a fence gives to it. */
export function exampleFileName(content: string, offset: number): string | undefined {
  return FILE_MARKER_REGEX.exec(content.slice(0, offset).trimEnd())?.[1];
}

/** The named files of a page, by file name. */
export function readExampleFiles(content: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const match of content.matchAll(CODE_BLOCK_REGEX)) {
    const name = exampleFileName(content, match.index);
    if (name === undefined) continue;
    if (files.has(name)) {
      throw new Error(`Two examples of one page are marked as the file ${name}`);
    }
    files.set(name, match[2]!.trim());
  }
  return files;
}

/** True when a file declares `params`, so another file has to give the values. */
export function isTemplateFile(code: string): boolean {
  return (parse(code).ast?.meta?.params?.length ?? 0) > 0;
}

/**
 * The marked file for an import, or undefined when the import needs a placeholder.
 * Without values the real file works only when no param has to be given.
 */
export function fileForImport(
  files: ReadonlyMap<string, string>,
  name: string,
  givesValues: boolean
): string | undefined {
  const code = files.get(name);
  if (code === undefined || givesValues) return code;
  const params = parse(code).ast?.meta?.params ?? [];
  const needsValue = params.some((param) => !param.optional && param.defaultValue === undefined);
  return needsValue ? undefined : code;
}

interface FileImport {
  name: string;
  givesValues: boolean;
}

/** The files which a file imports. A relative path starts at the folder of the file. */
function importsOf(name: string, code: string): FileImport[] {
  const ast = parse(code).ast;
  if (!ast) return [];
  const declarations = [
    ...(ast.inherit ? [ast.inherit] : []),
    ...ast.uses,
    ...ast.blocks.flatMap((block) => getInlineUses(block)),
  ];
  return declarations.map(({ path, params }) => {
    const target = path.isRelative
      ? posix.join(posix.dirname(name), path.raw)
      : splitImportVersion(path.raw).path;
    return {
      name: /\.(?:prs|md)$/.test(target) ? target : `${target}.prs`,
      givesValues: (params?.length ?? 0) > 0,
    };
  });
}

/**
 * Add the marked files which the marked files import, over any number of levels.
 * A file is read once, so files which import each other are no problem.
 */
export function withNestedFiles(
  imported: ReadonlyMap<string, string>,
  pageFiles: ReadonlyMap<string, string>
): Map<string, string> {
  const files = new Map(imported);
  // A placeholder has the name of a marked file, but not its text
  const open = [...files].filter(([name, code]) => pageFiles.get(name) === code);
  for (const [name, code] of open) {
    for (const nested of importsOf(name, code)) {
      const text = fileForImport(pageFiles, nested.name, nested.givesValues);
      if (text === undefined || files.get(nested.name) === text) continue;
      files.set(nested.name, text);
      open.push([nested.name, text]);
    }
  }
  return files;
}

/**
 * Marked files with `params` which no badge opens, so nothing checks them.
 * The text is compared too, because a placeholder has the same name.
 */
export function unusedTemplates(
  files: ReadonlyMap<string, string>,
  badges: ReadonlyArray<ReadonlyMap<string, string>>
): string[] {
  return [...files]
    .filter(([name, code]) => isTemplateFile(code) && !badges.some((b) => b.get(name) === code))
    .map(([name]) => name);
}

/** Names which the generated files print as `{{name}}`, each one once. */
export function findUnboundNames(outputs: Iterable<string>): string[] {
  const names = new Set<string>();
  for (const output of outputs) {
    for (const match of output.matchAll(UNBOUND_NAME_REGEX)) {
      names.add(match[1]!);
    }
  }
  return [...names];
}
