/**
 * Language server of PromptScript. The analysis functions are pure: they take
 * the text of a file and know nothing about an editor.
 *
 * @packageDocumentation
 */
export { completions } from './completion.js';
export { diagnose } from './diagnostics.js';
export { formatEdits } from './format.js';
export {
  definitionsAt,
  readNavigation,
  referencesAt,
  type ImportPlace,
  type NamePlace,
  type Navigation,
} from './navigation.js';
export { hoverAt } from './hover.js';
export { localImportTarget } from './local-import.js';
export { outline, type Outline } from './outline.js';
export { toRange, splitLines } from './range.js';
export { RULE_READINGS, type RuleReading, type FileFacts } from './rules.js';
export { startServer } from './server.js';
