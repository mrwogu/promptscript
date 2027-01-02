/**
 * Validates that every PromptScript snippet in the documentation can be
 * tokenized by the parser and highlighted by Shiki with the TextMate grammar,
 * the same pair the docs site uses.
 *
 * Snippets are only skipped when they are pseudo-code overviews, so a
 * documented construct that no lexer understands fails the build. Code in a
 * fence inside a prompt must get the scopes of its own language.
 *
 * Usage: pnpm docs:highlight:check
 * Exit codes:
 *   0 - Every snippet tokenizes
 *   1 - A snippet produced a lexer error or has code without colours
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createHighlighter, type BundledLanguage, type LanguageRegistration } from 'shiki';
// Uses .js extension per swc-node convention (see check-grammar.mts for reference)
import { tokenize } from '../packages/parser/src/lexer/index.js';
import {
  fenceNames,
  languagesWithoutColours,
  promptscriptLanguage,
} from '../apps/docs/src/plugins/promptscript-language.mjs';

interface Snippet {
  readonly file: string;
  readonly line: number;
  readonly code: string;
}

const DOCS_ROOT = resolve('docs');
// Mirrors the exclusions in validate-docs-examples.mts: generated API pages
// carry TSDoc examples that are not standalone PromptScript.
const EXCLUDED_DIRS = new Set(['__snapshots__', 'api-reference']);
// A snippet with a code fence inside has a longer fence around it
const FENCE = /^(`{3,})promptscript[^\n]*\n([\s\S]*?)^\1`*[ \t]*$/gm;

function collectMarkdownFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (EXCLUDED_DIRS.has(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      files.push(...collectMarkdownFiles(path));
    } else if (entry.endsWith('.md')) {
      files.push(path);
    }
  }
  return files;
}

function collectSnippets(): Snippet[] {
  const snippets: Snippet[] = [];
  for (const file of collectMarkdownFiles(DOCS_ROOT)) {
    const text = readFileSync(file, 'utf-8');
    for (const match of text.matchAll(FENCE)) {
      snippets.push({
        file: relative(process.cwd(), file),
        line: text.slice(0, match.index).split('\n').length + 1,
        code: match[2]!,
      });
    }
  }
  return snippets;
}

/** The lines of a snippet which are not in a code fence inside of it. */
function withoutFencedCode(code: string): string {
  const kept: string[] = [];
  let fence = '';
  for (const line of code.split('\n')) {
    const text = line.trim();
    const ticks = /^`*/.exec(text)![0];
    if (fence !== '') {
      // Only a line of at least as many quotes and nothing else ends the code
      if (ticks === text && ticks.startsWith(fence)) fence = '';
    } else if (ticks.length >= 3) fence = ticks;
    else kept.push(line);
  }
  return kept.join('\n');
}

/**
 * Snippets that spell out the shape of the language rather than real code. In code of another
 * language three dots can be real syntax, such as a spread.
 */
function isPseudoCode(code: string): boolean {
  const own = withoutFencedCode(code);
  return own.includes('...') || own.includes('[as alias]');
}

const grammar = JSON.parse(
  readFileSync(resolve('apps/vscode/syntaxes/promptscript.tmLanguage.json'), 'utf-8')
) as LanguageRegistration;
const language = promptscriptLanguage(grammar);
const highlighter = await createHighlighter({
  langs: [language, ...language.embeddedLangsLazy],
  themes: ['github-dark'],
});

interface Part {
  readonly text: string;
  readonly scopes: readonly string[];
}

/** The text of a snippet with its scopes, without white space. */
function partsOf(code: string): Part[] {
  const lines = highlighter.codeToTokensBase(code, {
    // Registered at runtime from the grammar above, so not a bundled id.
    lang: 'promptscript' as BundledLanguage,
    theme: 'github-dark',
    includeExplanation: true,
  });
  return lines
    .flat()
    .flatMap((token) => token.explanation ?? [])
    .map((part) => ({
      text: part.content.trim(),
      scopes: part.scopes.map((scope) => scope.scopeName),
    }))
    .filter((part) => part.text !== '');
}

/**
 * Text the grammar marks invalid, or leaves unscoped while it is not a plain
 * word. Property keys stay unscoped on purpose, so words are fine.
 */
function highlightFailures(parts: readonly Part[]): string[] {
  const bad = parts.filter(({ text, scopes }) => {
    const invalid = scopes.some((scope) => scope.startsWith('invalid'));
    return invalid || (scopes.length === 1 && !/^[\w\s.-]+$/.test(text));
  });
  return [...new Set(bad.map((part) => part.text))];
}

const fenceLanguages = Object.values(language.repository ?? {}).flatMap((rule) => fenceNames(rule));

const snippets = collectSnippets().filter((snippet) => !isPseudoCode(snippet.code));
const errors: string[] = [];

for (const snippet of snippets) {
  const lexerErrors = tokenize(snippet.code).errors ?? [];
  for (const error of lexerErrors) {
    errors.push(`${snippet.file}:${snippet.line} parser lexer: ${error.message}`);
  }
}

for (const snippet of snippets) {
  const parts = partsOf(snippet.code);
  const tokens = highlightFailures(parts);
  if (tokens.length > 0) {
    errors.push(`${snippet.file}:${snippet.line} TextMate grammar rejects ${tokens.join(', ')}`);
  }
  for (const name of languagesWithoutColours(parts, fenceLanguages)) {
    errors.push(`${snippet.file}:${snippet.line} fenced ${name} code has no colours`);
  }
}

if (errors.length > 0) {
  console.error('\nDocumentation snippets that no lexer can highlight:\n');
  for (const error of errors) {
    console.error(`  ${error}`);
  }
  console.error(
    '\nReferences: packages/parser/src/lexer/tokens.ts, apps/vscode/syntaxes/promptscript.tmLanguage.json\n'
  );
  process.exit(1);
}

console.log(`All ${snippets.length} documentation snippets tokenize.`);
