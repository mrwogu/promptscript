/**
 * Validates that the TextMate grammar covers all Chevrotain lexer tokens.
 * Similar to check-schema.sh — ensures grammar stays in sync with the parser.
 *
 * Usage: pnpm grammar:check
 * Exit codes:
 *   0 - All tokens covered
 *   1 - Missing token coverage
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  bundledLanguages,
  bundledLanguagesAlias,
  createHighlighter,
  type LanguageRegistration,
} from 'shiki';
import { BLOCK_TYPES } from '../packages/core/src/types/constants.js';
import {
  CONTEXTUAL_DIRECTIVES,
  CONTEXTUAL_OPERATION_DIRECTIVES,
} from '../packages/core/src/section-registry.js';
// Uses .js extension per swc-node convention (see validate-docs-examples.mts for reference)
import { allTokens } from '../packages/parser/src/lexer/tokens.js';
import {
  fenceNames,
  promptscriptLanguage,
} from '../apps/docs/src/plugins/promptscript-language.mjs';
import {
  prsLanguageConfiguration,
  prsLanguageDefinition,
} from '../packages/playground/src/utils/prs-language.js';

/** Maps each Chevrotain token name to the required TextMate scope prefix. */
const TOKEN_SCOPE_MAP: Record<string, string> = {
  LineComment: 'comment.line',
  TextBlock: 'string.quoted.triple',
  StringLiteral: 'string.quoted',
  NumberLiteral: 'constant.numeric',
  EnvVar: 'variable.other.env',
  True: 'constant.language',
  False: 'constant.language',
  Null: 'constant.language',
  PathReference: 'entity.name.import',
  SshPath: 'entity.name.import',
  RelativePath: 'entity.name.import',
  UrlPath: 'entity.name.import',
  Meta: 'keyword.control',
  Inherit: 'keyword.control',
  Use: 'keyword.control',
  Extend: 'keyword.control',
  As: 'keyword.control',
  Into: 'keyword.control',
  At: 'entity.name.tag',
  Range: 'keyword.other',
  Enum: 'keyword.other',
  StringType: 'support.type',
  NumberType: 'support.type',
  BooleanType: 'support.type',
  TemplateOpen: 'punctuation.definition.template',
  TemplateClose: 'punctuation.definition.template',
  Dash: 'punctuation.definition.list',
  DotDot: 'keyword.operator',
  LBrace: 'punctuation',
  RBrace: 'punctuation',
  LBracket: 'punctuation',
  RBracket: 'punctuation',
  LParen: 'punctuation',
  RParen: 'punctuation',
  Colon: 'punctuation',
  Comma: 'punctuation',
  Equals: 'punctuation',
  Question: 'punctuation',
  Bang: 'keyword.operator',
  Dot: 'punctuation',
};

const TOKEN_SAMPLES: Record<string, { source: string; image: string }> = {
  LineComment: { source: '# comment', image: '# comment' },
  TextBlock: { source: '"""', image: '"""' },
  StringLiteral: { source: '"value"', image: '"' },
  NumberLiteral: { source: '-3.14', image: '-3.14' },
  EnvVar: { source: '${API_KEY:-none}', image: '${API_KEY:-none}' },
  True: { source: 'true', image: 'true' },
  False: { source: 'false', image: 'false' },
  Null: { source: 'null', image: 'null' },
  PathReference: { source: '@scope/path@1.0.0', image: '@scope/path@1.0.0' },
  SshPath: {
    source: 'git@github.com:org/repo/path',
    image: 'git@github.com:org/repo/path',
  },
  RelativePath: { source: '../path/file.prs', image: '../path/file.prs' },
  UrlPath: { source: 'github.com/org/repo/path@main', image: 'github.com/org/repo/path@main' },
  Meta: { source: '@meta', image: '@meta' },
  Inherit: { source: '@inherit', image: '@inherit' },
  Use: { source: '@use', image: '@use' },
  Extend: { source: '@extend', image: '@extend' },
  As: { source: 'as', image: 'as' },
  Into: { source: 'into', image: 'into' },
  At: { source: '@custom-block', image: '@custom-block' },
  Range: { source: 'range', image: 'range' },
  Enum: { source: 'enum', image: 'enum' },
  StringType: { source: 'string', image: 'string' },
  NumberType: { source: 'number', image: 'number' },
  BooleanType: { source: 'boolean', image: 'boolean' },
  TemplateOpen: { source: '{{', image: '{{' },
  TemplateClose: { source: '}}', image: '}}' },
  Dash: { source: '- "value"', image: '-' },
  DotDot: { source: '..', image: '..' },
  LBrace: { source: '{', image: '{' },
  RBrace: { source: '}', image: '}' },
  LBracket: { source: '[', image: '[' },
  RBracket: { source: ']', image: ']' },
  LParen: { source: '(', image: '(' },
  RParen: { source: ')', image: ')' },
  Colon: { source: ':', image: ':' },
  Comma: { source: ',', image: ',' },
  Equals: { source: '=', image: '=' },
  Question: { source: '?', image: '?' },
  Bang: { source: '!:', image: '!' },
  Dot: { source: '.', image: '.' },
};

/** Tokens that don't need TextMate scopes. */
const EXCLUDED_TOKENS = new Set(['WhiteSpace', 'Identifier']);

interface TmPattern {
  include?: string;
  name?: string;
  contentName?: string;
  match?: string;
  begin?: string;
  end?: string;
  patterns?: TmPattern[];
  beginCaptures?: Record<string, { name?: string }>;
  endCaptures?: Record<string, { name?: string }>;
}

interface TmGrammar {
  patterns: TmPattern[];
  repository?: Record<string, TmPattern>;
}

interface VscodeLanguageConfiguration {
  comments?: {
    lineComment?: string;
  };
  brackets?: string[][];
  autoClosingPairs?: Array<{ open: string; close: string; notIn?: string[] }>;
  surroundingPairs?: Array<{ open: string; close: string }>;
  folding?: {
    markers?: {
      start?: string;
      end?: string;
    };
  };
}

function matchesAtStart(pattern: string, sample: { source: string; image: string }): boolean {
  const match = new RegExp(pattern).exec(sample.source);
  return match?.index === 0 && match[0] === sample.image;
}

function providesScope(
  pattern: TmPattern,
  expectedScope: string,
  sample: { source: string; image: string }
): boolean {
  const directScopes = [pattern.name, pattern.contentName].filter(
    (scope): scope is string => scope !== undefined
  );

  if (directScopes.some((scope) => scope.startsWith(expectedScope))) {
    if (pattern.match && matchesAtStart(pattern.match, sample)) return true;
    if (pattern.begin && matchesAtStart(pattern.begin, sample)) return true;
    if (pattern.end && matchesAtStart(pattern.end, sample)) return true;
  }

  if (
    pattern.begin &&
    Object.values(pattern.beginCaptures ?? {}).some((capture) =>
      capture.name?.startsWith(expectedScope)
    ) &&
    matchesAtStart(pattern.begin, sample)
  ) {
    return true;
  }

  if (
    pattern.end &&
    Object.values(pattern.endCaptures ?? {}).some((capture) =>
      capture.name?.startsWith(expectedScope)
    ) &&
    matchesAtStart(pattern.end, sample)
  ) {
    return true;
  }

  return pattern.patterns?.some((child) => providesScope(child, expectedScope, sample)) ?? false;
}

// --- Main ---

const grammarPath = resolve('apps/vscode/syntaxes/promptscript.tmLanguage.json');
const grammarJson = readFileSync(grammarPath, 'utf-8');
const grammar = JSON.parse(grammarJson) as TmGrammar;
const languageConfigurationPath = resolve('apps/vscode/language-configuration.json');
const vscodeLanguageConfiguration = JSON.parse(
  readFileSync(languageConfigurationPath, 'utf-8')
) as VscodeLanguageConfiguration;
const grammarPatterns = [...grammar.patterns, ...Object.values(grammar.repository ?? {})];

// Check each token
const missing: Array<{ token: string; expected: string }> = [];
const syncErrors: string[] = [];

const languageConfigurationComparisons: Array<{
  name: string;
  vscode: unknown;
  monaco: unknown;
}> = [
  {
    name: 'line comments',
    vscode: vscodeLanguageConfiguration.comments?.lineComment,
    monaco: prsLanguageConfiguration.comments?.lineComment,
  },
  {
    name: 'brackets',
    vscode: vscodeLanguageConfiguration.brackets,
    monaco: prsLanguageConfiguration.brackets,
  },
  {
    name: 'auto-closing pairs',
    vscode: vscodeLanguageConfiguration.autoClosingPairs,
    monaco: prsLanguageConfiguration.autoClosingPairs,
  },
  {
    name: 'surrounding pairs',
    vscode: vscodeLanguageConfiguration.surroundingPairs,
    monaco: prsLanguageConfiguration.surroundingPairs,
  },
  {
    name: 'folding start marker',
    vscode: vscodeLanguageConfiguration.folding?.markers?.start,
    monaco: prsLanguageConfiguration.folding?.markers?.start?.source,
  },
  {
    name: 'folding end marker',
    vscode: vscodeLanguageConfiguration.folding?.markers?.end,
    monaco: prsLanguageConfiguration.folding?.markers?.end?.source,
  },
];

for (const comparison of languageConfigurationComparisons) {
  if (JSON.stringify(comparison.vscode) !== JSON.stringify(comparison.monaco)) {
    syncErrors.push(`VS Code and Monaco ${comparison.name} differ`);
  }
}

for (const token of allTokens) {
  const tokenName = token.name;

  if (EXCLUDED_TOKENS.has(tokenName)) continue;

  const expectedPrefix = TOKEN_SCOPE_MAP[tokenName];
  const sample = TOKEN_SAMPLES[tokenName];

  if (!expectedPrefix) {
    missing.push({ token: tokenName, expected: '(not in TOKEN_SCOPE_MAP - add it)' });
    continue;
  }
  if (!sample) {
    missing.push({ token: tokenName, expected: '(not in TOKEN_SAMPLES - add it)' });
    continue;
  }

  const found = grammarPatterns.some((pattern) => providesScope(pattern, expectedPrefix, sample));
  if (!found) {
    missing.push({ token: tokenName, expected: expectedPrefix });
  }
}

const expectedBlockDirectives = BLOCK_TYPES.map((blockType) => `@${blockType}`);
const expectedContextualDirectives = [...CONTEXTUAL_DIRECTIVES];
const expectedContextualOperations = [...CONTEXTUAL_OPERATION_DIRECTIVES];
const monacoDirectives = new Set(prsLanguageDefinition.directives as string[]);
for (const directive of [...expectedBlockDirectives, ...expectedContextualDirectives]) {
  if (!monacoDirectives.has(directive)) {
    syncErrors.push(`Monaco grammar is missing directive ${directive}`);
  }
}
const monacoOperations = new Set(prsLanguageDefinition.operationDirectives as string[]);
for (const directive of expectedContextualOperations) {
  if (!monacoOperations.has(directive)) {
    syncErrors.push(`Monaco grammar is missing contextual operation ${directive}`);
  }
}

const textMateOperationPattern = grammar.repository?.['override-directive']?.match;
if (!textMateOperationPattern) {
  syncErrors.push('TextMate grammar does not define override-directive.match');
} else {
  const operationRegex = new RegExp(`^(?:${textMateOperationPattern})`);
  for (const directive of expectedContextualOperations) {
    if (!operationRegex.test(`${directive} standards.testing {`)) {
      syncErrors.push(`TextMate grammar does not match contextual operation ${directive}`);
    }
  }
}

const textMateBlockPattern = grammar.repository?.['block-directive']?.match;
if (!textMateBlockPattern) {
  syncErrors.push('TextMate grammar does not define block-directive.match');
} else {
  const blockRegex = new RegExp(`^(?:${textMateBlockPattern})$`);
  for (const directive of expectedBlockDirectives) {
    if (!blockRegex.test(directive)) {
      syncErrors.push(`TextMate grammar does not match block directive ${directive}`);
    }
  }
}

const textMateControlPattern = grammar.repository?.['control-directive']?.match;
if (!textMateControlPattern) {
  syncErrors.push('TextMate grammar does not define control-directive.match');
} else {
  const controlRegex = new RegExp(`^(?:${textMateControlPattern})$`);
  for (const directive of expectedContextualDirectives) {
    if (!controlRegex.test(directive)) {
      syncErrors.push(`TextMate grammar does not match contextual directive ${directive}`);
    }
  }
}

for (const textRule of ['text-body', 'triple-string']) {
  if (!grammar.repository?.[textRule]?.patterns?.some((p) => p.include === '#text-parts')) {
    syncErrors.push(`TextMate ${textRule} is missing #text-parts`);
  }
}
for (const stringRule of ['double-string', 'single-string', 'text-parts']) {
  const nestedIncludes = new Set(
    grammar.repository?.[stringRule]?.patterns
      ?.map((pattern) => pattern.include)
      .filter((include): include is string => include !== undefined) ?? []
  );
  for (const requiredInclude of ['#escaped-slot', '#template-in-string', '#env-variable']) {
    if (!nestedIncludes.has(requiredInclude)) {
      syncErrors.push(`TextMate ${stringRule} is missing ${requiredInclude}`);
    }
  }
}

// --- Runtime slots and slot escapes ---
// {{input.name}} is a runtime slot and \{{ an escaped brace pair, in every
// string form. Both highlighters must agree, so check real tokenization.

function shikiKnows(language: string): boolean {
  return language in bundledLanguages || language in bundledLanguagesAlias;
}

// The same languages as on the docs site
const docsLanguage = promptscriptLanguage(grammar as unknown as LanguageRegistration);
const embeddedLanguages = docsLanguage.embeddedLangsLazy.filter((name) => shikiKnows(name));
const slotHighlighter = await createHighlighter({
  langs: [docsLanguage, ...embeddedLanguages],
  themes: ['github-dark'],
});

function partsOf(code: string): Array<{ content: string; scopes: string[] }> {
  return slotHighlighter
    .codeToTokens(code, { lang: 'promptscript', theme: 'github-dark', includeExplanation: true })
    .tokens.flat()
    .flatMap((token) => token.explanation ?? [])
    .map((part) => ({ content: part.content, scopes: part.scopes.map((s) => s.scopeName) }));
}

function scopesOf(code: string, text: string): string[] {
  return partsOf(code).find((part) => part.content === text)?.scopes ?? [];
}

/**
 * Scopes of the token that holds `text`, however the line is split. A missing
 * token fails the check: an open string takes a whole line as one token.
 */
function isOutsideString(code: string, text: string): boolean {
  const part = partsOf(code).find((candidate) => candidate.content.includes(text));
  return part !== undefined && !part.scopes.includes('string.quoted.triple.prs');
}

const LONG_FENCE = '"'.repeat(4);
const slotForms: Array<[string, (body: string) => string]> = [
  ['double-quoted string', (body) => `@prompts { p: { user: "${body}" } }`],
  ['single-quoted string', (body) => `@prompts { p: { user: '${body}' } }`],
  ['text block', (body) => `@prompts { p: { user: """${body}""" } }`],
  ['long fence', (body) => `@prompts { p: { user: ${LONG_FENCE}\n${body}\n${LONG_FENCE} } }`],
];
for (const [form, wrap] of slotForms) {
  if (!scopesOf(wrap('{{input.name}}'), 'input.').includes('variable.language.slot.prs')) {
    syncErrors.push(`TextMate does not scope input. as a runtime slot in a ${form}`);
  }
  if (scopesOf(wrap('{{ns.name}}'), 'ns').includes('variable.language.slot.prs')) {
    syncErrors.push(`TextMate scopes another namespace as a runtime slot in a ${form}`);
  }
  const escaped = scopesOf(wrap(String.raw`\{{input.name}}`), String.raw`\{{`);
  if (!escaped.includes('constant.character.escape.prs')) {
    syncErrors.push(String.raw`TextMate does not scope \{{ as an escape in a ${form}`);
  }
  if (escaped.includes('invalid.illegal.escape.prs')) {
    syncErrors.push(String.raw`TextMate marks \{{ as an illegal escape in a ${form}`);
  }
}

// A long fence stays open across `"""` and ends at its own quote count.
const fenced = `@identity {\n${LONG_FENCE}\n""" a """\nbody\n${LONG_FENCE}\n}\nafter: true`;
const stringScope = 'string.quoted.triple.prs';
if (!scopesOf(fenced, 'body').includes(stringScope)) {
  syncErrors.push('TextMate closes a long fence at """');
}
if (!isOutsideString(fenced, 'after')) {
  syncErrors.push('TextMate does not close a long fence');
}
const openCode = `@identity {\n${LONG_FENCE}\n\`\`\`ts\nx\n${LONG_FENCE}\n}\nafter: true`;
if (!isOutsideString(openCode, 'after')) {
  syncErrors.push('TextMate does not close a long fence around an open code fence');
}
if (!isOutsideString(`@identity {\n${'"'.repeat(6)}\n  after: true\n}`, 'after')) {
  syncErrors.push('TextMate reads two empty blocks as a long fence');
}

// Open code and open slots end at the closing quotes of their text block.
const TRIPLE = '"'.repeat(3);
const block = (quotes: string, body: string): string =>
  `@identity {\n${quotes}\n${body}\n${quotes}\n}\nafter: true`;
const openConstructs: Array<[string, string]> = [
  ['an open code fence in a text block', block(TRIPLE, '```ts\nx')],
  [
    'an open code fence before closing quotes after text',
    `@a {\n${TRIPLE}\n\`\`\`\nx ${TRIPLE}\n}\nafter: true`,
  ],
  [
    'a code fence closed on the line of the closing quotes',
    `@a {\n${TRIPLE}\n\`\`\`ts\nx\n\`\`\`${TRIPLE}\n}\nafter: true`,
  ],
  ['an open slot in a text block', block(TRIPLE, '{{')],
  ['an open slot in a long fence', block(LONG_FENCE, '{{')],
];
for (const [name, code] of openConstructs) {
  if (!isOutsideString(code, 'after')) {
    syncErrors.push(`TextMate does not close ${name}`);
  }
}

// Only the same number of quotes closes a long fence, also inside open code.
const fiveQuotes = block('"'.repeat(5), `\`\`\`ts\n${LONG_FENCE}\nkeep`);
const kept = partsOf(fiveQuotes).find((part) => part.content.includes('keep'));
if (!kept?.scopes.some((scope) => scope.startsWith('meta.embedded.block'))) {
  syncErrors.push('TextMate ends open code at a shorter quote run');
}
if (!isOutsideString(fiveQuotes, 'after')) {
  syncErrors.push('TextMate does not close a long fence of five quotes');
}

// Monaco: the same escape rule must come before the template rule in each string state.
for (const state of ['string', 'stringSingle', 'multilineString', 'fencedString']) {
  const rules = (prsLanguageDefinition.tokenizer as Record<string, unknown[]>)[state] ?? [];
  const sources = rules.map((rule) => (Array.isArray(rule) ? (rule[0] as RegExp).source : ''));
  const escapeAt = sources.indexOf(String.raw`\\\{\{`);
  const templateAt = sources.indexOf(String.raw`\{\{`);
  if (escapeAt === -1 || templateAt === -1 || escapeAt > templateAt) {
    syncErrors.push(String.raw`Monaco ${state} does not read \{{ as an escape before {{`);
  }
}

// --- Embedded fenced code ---

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const fenceRules = Object.entries(grammar.repository ?? {}).filter(([name]) =>
  name.startsWith('fenced-')
);

if (!grammar.repository?.['text-body']?.patterns?.some((p) => p.include === '#code-fence')) {
  syncErrors.push('TextMate text-body is missing #code-fence');
}

const fenceLanguages = new Set<string>();
const fenceRuleLanguages = new Map<string, string[]>();
for (const [name, rule] of fenceRules) {
  if (name === 'fenced-code' || name === 'fenced-plain') continue;

  const languages = fenceNames(rule);
  if (languages.length === 0) {
    syncErrors.push(`TextMate ${name} does not name the languages it covers`);
    continue;
  }
  fenceRuleLanguages.set(name, languages);
  for (const language of languages) {
    fenceLanguages.add(language);
  }
  if (!rule.contentName?.startsWith('meta.embedded.block.')) {
    syncErrors.push(`TextMate ${name} is missing a meta.embedded.block scope`);
  }
}

if (fenceLanguages.size === 0) {
  syncErrors.push('TextMate grammar defines no embedded fence languages');
}

// The docs site highlights .prs with Shiki, so every embedded fence rule must
// start with a language Shiki ships. The site loads the first name of a rule, the
// others, like golang, are only names for the fence. All of them must give colours.
const FENCE_SAMPLES: Record<string, string> = {
  'fenced-typescript': "const a: string = 'b';",
  'fenced-tsx': "const a = <b c='d'>e</b>;",
  'fenced-javascript': "const a = 'b';",
  'fenced-json': '{ "a": true }',
  'fenced-yaml': 'a: true # b',
  'fenced-shell': 'if [ -f "$A" ]; then echo b; fi',
  'fenced-python': "return 'a' if b else None",
  'fenced-sql': "SELECT a FROM b WHERE c = 'd'",
  'fenced-go': 'func main() { return "a" }',
  'fenced-rust': 'fn main() { let a = "b"; }',
  'fenced-html': '<p class="a">b</p>',
  'fenced-css': 'a { color: red; }',
  'fenced-xml': '<a b="c">d</a>',
  'fenced-diff': '- a\n+ b',
  'fenced-markdown': '# A\n**b** c',
};

/** Colours of the code in a fence, without the lines of the fence. */
function fenceColours(language: string, sample: string): Set<string | undefined> {
  const code = `@identity {\n${TRIPLE}\n\`\`\`${language}\n${sample}\n\`\`\`\n${TRIPLE}\n}`;
  const { tokens } = slotHighlighter.codeToTokens(code, {
    lang: 'promptscript',
    theme: 'github-dark',
  });
  const inside = tokens.slice(3, 3 + sample.split('\n').length).flat();
  return new Set(inside.filter((token) => token.content.trim()).map((token) => token.color));
}

for (const [name, languages] of fenceRuleLanguages) {
  if (!shikiKnows(languages[0]!)) {
    syncErrors.push(`Shiki does not know ${languages[0]}, the first language of TextMate ${name}`);
    continue;
  }
  const sample = FENCE_SAMPLES[name];
  if (!sample) {
    syncErrors.push(`${name} is not in FENCE_SAMPLES - add it`);
    continue;
  }
  for (const language of languages) {
    if (fenceColours(language, sample).size < 2) {
      syncErrors.push(`Code in a ${language} fence inside a prompt has no colours`);
    }
  }
}

const monacoMultiline = (prsLanguageDefinition.tokenizer as Record<string, unknown[]>)[
  'multilineString'
];
const monacoEmbeds = monacoMultiline?.some(
  (rule) => Array.isArray(rule) && isRecord(rule[1]) && 'nextEmbedded' in rule[1]
);
if (!monacoEmbeds) {
  syncErrors.push('Monaco multilineString does not embed fenced code');
}

if (missing.length > 0 || syncErrors.length > 0) {
  if (missing.length > 0) {
    console.error('\nTextMate grammar is missing coverage for these tokens:\n');
  }
  for (const { token, expected } of missing) {
    console.error(`  ${token} → expected scope starting with "${expected}"`);
  }
  if (syncErrors.length > 0) {
    console.error('\nSyntax highlighters are out of sync:\n');
  }
  for (const error of syncErrors) {
    console.error(`  ${error}`);
  }
  console.error(
    '\nReferences: packages/parser/src/lexer/tokens.ts, packages/core/src/types/constants.ts\n'
  );
  process.exit(1);
} else {
  console.log('Syntax highlighters cover all parser tokens and block directives.');
}
