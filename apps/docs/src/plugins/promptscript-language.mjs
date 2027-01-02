/**
 * The languages a `fenced-*` rule of the grammar names, the usual id first.
 *
 * @param {{ begin?: string } | undefined} rule
 * @returns {string[]}
 */
export function fenceNames(rule) {
  return /\(([\w|]+)\)/.exec(rule?.begin ?? '')?.[1]?.split('|') ?? [];
}

/**
 * The TextMate grammar as a language for Shiki.
 *
 * Shiki does not load other languages because a grammar includes them, and code inside a
 * prompt then stays in one colour. So every language with a fence rule is named here.
 *
 * @template {{ repository?: Record<string, unknown> }} Grammar
 * @param {Grammar} grammar
 * @returns {Grammar & { name: string, aliases: string[], embeddedLangsLazy: string[] }}
 */
export function promptscriptLanguage(grammar) {
  const embedded = Object.entries(grammar.repository ?? {})
    .filter(([name]) => name.startsWith('fenced-'))
    .flatMap(([, rule]) => fenceNames(rule).slice(0, 1));
  return { ...grammar, name: 'promptscript', aliases: ['prs'], embeddedLangsLazy: embedded };
}
