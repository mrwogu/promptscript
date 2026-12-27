import { PRS_LANGUAGE_ID } from './prs-language';

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  prs: PRS_LANGUAGE_ID,
  js: 'javascript',
  cjs: 'javascript',
  mjs: 'javascript',
  ts: 'typescript',
  json: 'json',
  md: 'markdown',
  py: 'python',
  sh: 'shell',
  yaml: 'yaml',
  yml: 'yaml',
};

function languageOfExtension(path: string): string | undefined {
  const extension = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
  return Object.hasOwn(LANGUAGE_BY_EXTENSION, extension)
    ? LANGUAGE_BY_EXTENSION[extension]
    : undefined;
}

/** Monaco language of a file, plain text when the extension is unknown. */
export function languageForPath(path: string): string {
  return languageOfExtension(path) ?? 'plaintext';
}

/** A new name without a known extension is meant to be a PromptScript file. */
export function withDefaultExtension(path: string): string {
  return languageOfExtension(path) ? path : `${path}.prs`;
}
