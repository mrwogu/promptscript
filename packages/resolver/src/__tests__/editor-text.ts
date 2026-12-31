import { existsSync, readFileSync } from 'node:fs';

/**
 * An editor which has a text for every file, also for the ones which the resolver may not
 * read. A missing file gets a text with the mark, so a skipped check shows up in the output.
 */
export function editorWithEveryFile(mark: string): (path: string) => string {
  return (path) =>
    existsSync(path)
      ? readFileSync(path, 'utf-8')
      : `@meta { id: "t" syntax: "1.6.0" }\n@context { leaked: "${mark}" }`;
}
