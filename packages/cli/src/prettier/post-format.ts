import { resolve } from 'node:path';
import type { FormatterOutput } from '@promptscript/compiler';
import { collectSkillResourcePaths, isPromptTarget, type Logger } from '@promptscript/core';

/**
 * Markdown-family extensions that should be post-processed through Prettier.
 * Limited intentionally — Prettier's other parsers (e.g. CSS, JSON) are not
 * exercised by any current formatter target.
 */
const MARKDOWN_RE = /\.(md|mdx|markdown)$/i;

/**
 * Run Prettier (using the project's own configuration) over every markdown
 * output produced by the formatters, mutating the outputs map in place.
 *
 * Why: PromptScript formatters emit best-effort markdown, but they can't
 * perfectly anticipate every Prettier rule (table alignment, prose wrapping,
 * list-continuation indentation, trailing whitespace). Running Prettier as a
 * post-process guarantees every generated `.md` file already conforms to the
 * project's `.prettierrc` and so survives `nx format:check` / pre-commit hooks.
 *
 * The project's `.prettierignore` is intentionally NOT consulted here — these
 * files are owned by PromptScript and should always be normalised, even if a
 * user ignores them from manual prettier runs. Skill resource files
 * (templates, references, scripts) are the exception: they are copied as they
 * are, because scripts may read them byte for byte.
 *
 * @param outputs - Outputs from the compiler (mutated in place)
 * @param projectRoot - Project root used both for resolving Prettier configs
 *   and to give each file a realistic absolute path
 * @param logger - Logger used for verbose / debug diagnostics
 * @returns Post-format warning messages
 */
export async function postFormatWithPrettier(
  outputs: Map<string, FormatterOutput>,
  projectRoot: string,
  logger: Logger
): Promise<string[]> {
  const warnings: string[] = [];
  let prettier: typeof import('prettier');
  try {
    prettier = await import('prettier');
  } catch {
    const warning = 'Prettier not available; skipping markdown post-format.';
    warnings.push(warning);
    logger.verbose(warning);
    return warnings;
  }

  const queue: FormatterOutput[] = [];
  for (const output of outputs.values()) {
    collectOutputs(output, queue);
  }

  const skillResources = collectSkillResourcePaths(queue.map((output) => output.path));

  const formattable = queue.filter(
    (output) => isFormattable(output) && !skillResources.has(output.path)
  );
  const results = await Promise.all(
    formattable.map((output) => formatOutput(prettier, output, projectRoot, logger))
  );
  for (const result of results) warnings.push(...result);

  return warnings;
}

/**
 * Run Prettier over one output. Returns the warnings of this file, so the
 * caller can keep them in file order.
 */
async function formatOutput(
  prettier: typeof import('prettier'),
  output: FormatterOutput,
  projectRoot: string,
  logger: Logger
): Promise<string[]> {
  const warnings: string[] = [];
  const absPath = resolve(projectRoot, output.path);

  let config: import('prettier').Options | null = null;
  try {
    config = await prettier.resolveConfig(absPath);
  } catch {
    // Prettier's parser quotes the config file in its message, which can hold a token
    const warning =
      `Could not resolve Prettier config for ${output.path}. ` +
      'Check the syntax of the Prettier config file.';
    warnings.push(warning);
    logger.verbose(warning);
  }

  try {
    const formatted = await formatMarkdown(prettier, protectGlobAsterisks(output.content), {
      ...(config ?? {}),
      filepath: absPath,
      parser: 'markdown',
    });
    output.content = restoreGlobAsterisks(formatted);
  } catch (err) {
    const warning = `Prettier rejected ${output.path}: ${
      err instanceof Error ? err.message : String(err)
    }`;
    warnings.push(warning);
    logger.verbose(warning);
  }
  return warnings;
}

/** A code fence which names a language, the only code Prettier formats inside of Markdown. */
const TAGGED_FENCE = /(?:```|~~~)[ \t]*[^\s`~]/;

/**
 * Code stays as the author wrote it: Prettier reads `{{ x }}` of a template as a YAML mapping, and
 * it rewrites a script which shows a mistake on purpose. The formatters write the front matter, so
 * it is still formatted. `embeddedLanguageFormatting` of the project wins.
 */
async function formatMarkdown(
  prettier: typeof import('prettier'),
  content: string,
  options: import('prettier').Options
): Promise<string> {
  if (options.embeddedLanguageFormatting !== undefined || !TAGGED_FENCE.test(content)) {
    return prettier.format(content, options);
  }

  const asWritten = await prettier.format(content, {
    ...options,
    embeddedLanguageFormatting: 'off',
  });
  if (!frontMatterEnd(content)) return asWritten;

  // Cut what Prettier printed, and format only this part again, which is cheap
  const end = frontMatterEnd(asWritten);
  const head = await prettier.format(asWritten.slice(0, end), options);
  return head.slice(0, frontMatterEnd(head)) + asWritten.slice(end);
}

/** Where the closing line of the front matter ends, or 0 without front matter. */
function frontMatterEnd(text: string): number {
  if (!/^---[^\n]*\n/.test(text)) return 0;
  const close = /\n(?:---|\.\.\.)[^\S\n]*(?=\n|$)/.exec(text);
  return close ? close.index + close[0].length : 0;
}

/**
 * Stand-in for a glob asterisk while Prettier runs. A private use character,
 * so Prettier treats it as plain text.
 */
const GLOB_STAR = '\uE000';

/**
 * Hide the `*` of glob paths like `services/*` from Prettier. Two of them on
 * one line (`services/*, gateways/*`) parse as emphasis, and Prettier would
 * rewrite them to `_`, so the agent reads `services/_`. Fenced code is left
 * alone because Prettier may format embedded code.
 */
function protectGlobAsterisks(content: string): string {
  if (!content.includes('/*') || content.includes(GLOB_STAR)) return content;
  let fence: string | undefined;
  return content
    .split('\n')
    .map((line) => {
      const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (marker) {
        if (fence === undefined) fence = marker;
        else if (marker.startsWith(fence.charAt(0)) && marker.length >= fence.length)
          fence = undefined;
        return line;
      }
      return fence === undefined ? line.replaceAll('/*', `/${GLOB_STAR}`) : line;
    })
    .join('\n');
}

function restoreGlobAsterisks(content: string): string {
  return content.replaceAll(GLOB_STAR, '*');
}

/**
 * Whether Prettier should reformat an output: markdown, except a prompt-text preview, which must
 * keep the bytes of the system message of its bundle.
 */
function isFormattable(output: FormatterOutput): boolean {
  if (!MARKDOWN_RE.test(output.path)) return false;
  return output.target === undefined || !isPromptTarget(output.target);
}

/**
 * Flatten the nested `additionalFiles` structure so every output is visited
 * exactly once.
 */
function collectOutputs(output: FormatterOutput, into: FormatterOutput[]): void {
  into.push(output);
  if (output.additionalFiles) {
    for (const child of output.additionalFiles) {
      collectOutputs(child, into);
    }
  }
}
