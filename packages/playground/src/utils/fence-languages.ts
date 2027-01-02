/**
 * Languages of fenced code inside a prompt.
 */

import type * as Monaco from 'monaco-editor';

const DIFF_LANGUAGE_ID = 'diff';

/**
 * Monaco language id and the fence names which it colours. The names are the same as in the
 * `fenced-*` rules of the TextMate grammar, a spec compares them.
 */
export const FENCE_LANGUAGES: Record<string, readonly string[]> = {
  typescript: ['typescript', 'ts', 'tsx'],
  // The json language of Monaco loads only for a file of its own, not inside of a prompt
  javascript: ['javascript', 'js', 'mjs', 'cjs', 'json', 'jsonc'],
  yaml: ['yaml', 'yml'],
  shell: ['bash', 'sh', 'shell', 'zsh', 'console'],
  python: ['python', 'py'],
  sql: ['sql'],
  go: ['go', 'golang'],
  rust: ['rust', 'rs'],
  html: ['html'],
  css: ['css'],
  xml: ['xml'],
  [DIFF_LANGUAGE_ID]: ['diff', 'patch'],
  markdown: ['markdown', 'md'],
};

/** Monaco has no language for a diff. Code in a prompt is indented, so are the signs. */
const diffLanguageDefinition: Monaco.languages.IMonarchLanguage = {
  tokenizer: {
    root: [
      [/^\s*(?:\+\+\+|---|@@|diff |index ).*$/, 'diff.header'],
      [/^\s*\+.*$/, 'diff.inserted'],
      [/^\s*-.*$/, 'diff.deleted'],
      [/.+/, ''],
    ],
  },
};

export const diffThemeRules: Monaco.editor.ITokenThemeRule[] = [
  { token: 'diff.header', foreground: '67e8f9' },
  { token: 'diff.inserted', foreground: '4ade80' },
  { token: 'diff.deleted', foreground: 'f87171' },
];

export function registerDiffLanguage(monaco: typeof Monaco): void {
  monaco.languages.register({ id: DIFF_LANGUAGE_ID });
  monaco.languages.setMonarchTokensProvider(DIFF_LANGUAGE_ID, diffLanguageDefinition);
}
