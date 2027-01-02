// Examples which need a second file, shared by the playground links and the docs check.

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
