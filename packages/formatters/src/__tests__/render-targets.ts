import type { Program } from '@promptscript/core';
import { isPromptTarget } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import type { FormatOptions, FormatterOutput } from '../types.js';

/** The main file and every additional file a target writes. */
export function renderTarget(name: string, ast: Program, options: FormatOptions = {}): string {
  const Formatter = BUILTIN_FORMATTERS[name as keyof typeof BUILTIN_FORMATTERS];
  const collect = (output: FormatterOutput): string =>
    [output.content, ...(output.additionalFiles ?? []).map(collect)].join('\n');
  return collect(new Formatter().format(ast, options));
}

/** Every target that renders instructions, in its default and each version. */
export const TARGET_CASES = Object.keys(BUILTIN_FORMATTERS)
  .filter((name) => !isPromptTarget(name))
  .flatMap((name) => {
    const Formatter = BUILTIN_FORMATTERS[name as keyof typeof BUILTIN_FORMATTERS];
    const versions = Object.keys(Formatter.getSupportedVersions());
    return [undefined, ...versions].map((version) => ({ name, version }));
  });
