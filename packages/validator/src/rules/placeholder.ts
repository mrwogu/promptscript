/** The start of an environment variable, or a `{{name}}` parameter. */
const PLACEHOLDER = /\$\{|\{\{([^{}]*)\}\}/g;

/**
 * Names what is filled in later in the values of a finding, `${` for an environment variable and
 * the name for a parameter. The message does not repeat such a value, so an editor cannot tell
 * that from the text. Spread it into the finding.
 */
export function aboutValue(...texts: readonly (string | undefined)[]): {
  placeholders?: string[];
} {
  // A missing text joins as an empty one
  const placeholders = [...texts.join('\n').matchAll(PLACEHOLDER)].map(
    ([found, name]) => name?.trim() ?? found
  );
  return placeholders.length ? { placeholders } : {};
}
