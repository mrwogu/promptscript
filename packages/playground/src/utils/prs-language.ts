/**
 * Monaco language definition for PromptScript (.prs) files.
 */

import type * as Monaco from 'monaco-editor';
import {
  BLOCK_TYPES,
  CONTEXTUAL_DIRECTIVES,
  CONTEXTUAL_OPERATION_DIRECTIVES,
  EDITOR_CATALOGUE,
} from '@promptscript/core';
import { getCompletionContext, hasFieldSeparator } from '@promptscript/parser';

export const PRS_LANGUAGE_ID = 'promptscript';
const CONTROL_DIRECTIVES = ['@meta', '@inherit', '@extend', '@use', ...CONTEXTUAL_DIRECTIVES];
const BLOCK_DIRECTIVES = BLOCK_TYPES.map((blockType) => `@${blockType}`);

type Rules = Monaco.languages.IMonarchLanguageRule[];

/** Scope segments and the version behind a path, as `AT_SUFFIX` of the parser. */
const AT_SUFFIX = /(?:@[a-zA-Z0-9_^~./@-]+)?/.source;

/** A path token: the path itself, then what may follow its first "@". */
const importPath = (path: RegExp): RegExp => new RegExp(path.source + AT_SUFFIX);

/** The states that code and slots inside a text block move to. */
interface NestedStates {
  plain: string;
  code: string;
  slot: string;
}

/** Rules shared by both text block forms. */
function textBodyRules({ plain, code, slot }: NestedStates): Rules {
  return [
    // Fenced code hands its body to the language named by the info string.
    // Monaco colours it only when that language is registered; the plain
    // fence rule keeps the delimiters styled either way.
    [/(```)([\w+#.-]+)/, { token: 'string.fence', next: code, nextEmbedded: '$2' }],
    [/```/, 'string.fence', plain],
    // \{{ is an escaped brace pair, not the start of a template or slot
    [/\\\{\{/, 'string.escape'],
    [/\{\{/, 'variable.template', slot],
    // Environment variables inside multiline strings
    [/\$\{[A-Za-z_][A-Za-z0-9_]*(?::-[^}]*)?\}/, 'variable.env'],
    [/[^"{$`\\]+/, 'string'],
    [/\\/, 'string'],
    [/\$(?!\{)/, 'string'],
    [/\{(?!\{)/, 'string'],
    [/`/, 'string'],
  ];
}

/** A slot after its opening braces; `rest` follows its first name. */
function slotRules(rest: string): Rules {
  return [
    // Runtime slot namespace, only right after the opening braces: {{input.name}}
    [/input\.(?=[a-zA-Z_])/, { token: 'variable.slot', switchTo: rest }],
    [/[a-zA-Z_][\w-]*/, { token: 'variable.name', switchTo: rest }],
    [/\}\}/, 'variable.template', '@pop'],
  ];
}

const SLOT_REST_RULES: Rules = [
  [/[a-zA-Z_][\w-]*/, 'variable.name'],
  [/\./, 'delimiter'],
  [/\}\}/, 'variable.template', '@pop'],
];

/**
 * Code and slots left open inside a text block still end at its closing quotes.
 * `closer` consumes those quotes, `ahead` stops in front of them.
 */
function nestedStates(
  names: NestedStates & { rest: string },
  closer: RegExp,
  ahead: RegExp
): Record<string, Rules> {
  const close: Monaco.languages.IMonarchLanguageRule = [closer, 'string', '@popall'];
  return {
    [names.plain]: [
      close,
      [/```/, 'string.fence', '@pop'],
      [/[^`"]+/, 'string'],
      [/[`"]/, 'string'],
    ],
    [names.code]: [
      [ahead, { token: '', next: '@pop', nextEmbedded: '@pop' }],
      [/```/, { token: 'string.fence', next: '@pop', nextEmbedded: '@pop' }],
    ],
    [names.slot]: [close, ...slotRules(`@${names.rest}`)],
    [names.rest.split('.')[0]!]: [close, ...SLOT_REST_RULES],
  };
}

/**
 * PRS language tokens configuration for Monaco editor.
 */
export const prsLanguageDefinition: Monaco.languages.IMonarchLanguage = {
  defaultToken: '',
  tokenPostfix: '.prs',

  keywords: ['true', 'false', 'null', 'string', 'number', 'boolean', 'range', 'enum', 'as', 'into'],

  // Directive names
  directives: [...CONTROL_DIRECTIVES, ...BLOCK_DIRECTIVES],
  operationDirectives: [...CONTEXTUAL_OPERATION_DIRECTIVES],

  // Operators and symbols
  operators: [':', '!'],
  symbols: /[=><!~?:&|+\-*/^%]+/,

  // Escapes in strings
  escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/,

  // Tokenizer rules
  tokenizer: {
    root: [
      // Comments
      [/#.*$/, 'comment'],

      // SSH paths (git@host:org/repo[/@scope/name][@version]), before URL paths
      // because the host part alone also looks like one.
      [importPath(/git@[a-zA-Z0-9.-]+:[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_/.-]+/), 'string.url'],

      // Registry paths (@scope/path[/@scope/name][@version])
      [importPath(/@[a-zA-Z_][a-zA-Z0-9_-]*\/[a-zA-Z0-9_/.-]*/), 'string.url'],

      // Contextual operations require a target path before the body.
      // Monarch reads a literal @word in a pattern as an attribute reference,
      // so the directive name is wrapped in a group to keep it literal.
      [/@(?:override)(?=\s+[a-zA-Z_][\w-]*(?:\.[a-zA-Z_][\w-]*)*\s*\{)/, 'keyword.directive'],

      // Directives
      [
        /@[a-zA-Z_][\w-]*/,
        {
          cases: {
            '@directives': 'keyword.directive',
            '@default': 'identifier.directive',
          },
        },
      ],

      // URL paths (github.com/org/repo[/@scope/name][@version])
      [
        importPath(/\b[a-zA-Z][a-zA-Z0-9-]*(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}\/[a-zA-Z0-9_./-]+/),
        'string.url',
      ],

      // Relative paths
      [/(?:\.\.\/|\.\/)[a-zA-Z0-9_/.-]+/, 'string.url'],

      // Identifiers and keywords
      [
        /[a-zA-Z_][\w-]*/,
        {
          cases: {
            '@keywords': 'keyword',
            '@default': 'identifier',
          },
        },
      ],

      // Whitespace
      { include: '@whitespace' },

      // Template expressions {{variable}}
      [/\{\{(?=\s*[A-Za-z_][\w-]*\s*\}\})/, 'variable.template', '@templateExpression'],

      // Environment variables ${VAR} or ${VAR:-default}
      [/\$\{[A-Za-z_][A-Za-z0-9_]*(?::-[^}]*)?\}/, 'variable.env'],

      // Numbers
      [/-?\d+(?:\.\d+)?/, 'number'],

      // Delimiters and operators
      [/[{}()[\]]/, '@brackets'],
      [/!(?=\s*:)/, 'operator.replace'],
      [/\.\./, 'operator.range'],
      [/-(?!\d)/, 'delimiter.list-marker'],
      [/[:,.=?]/, 'delimiter'],

      // Strings
      // Four or more quotes alone at the end of a line. A multiple of three is empty blocks.
      [/(?<!")(?:""")+""?(?=\s*$)/, 'string', '@fencedString.$0'],
      [/"""/, 'string', '@multilineString'],
      [/"([^"\\]|\\.)*$/, 'string.invalid'],
      [/"/, 'string', '@string'],
      [/'([^'\\]|\\.)*$/, 'string.invalid'],
      [/'/, 'string', '@stringSingle'],
    ],

    templateExpression: [
      [/[a-zA-Z_][\w-]*/, 'variable.name'],
      [/\}\}/, 'variable.template', '@pop'],
    ],

    whitespace: [
      [/[ \t\r\n]+/, 'white'],
      [/#.*$/, 'comment'],
    ],

    string: [
      // \{{ is an escaped brace pair, not the start of a template or slot
      [/\\\{\{/, 'string.escape'],
      // Template expressions inside strings
      [/\{\{/, 'variable.template', '@templateExpressionInString'],
      // Environment variables inside strings
      [/\$\{[A-Za-z_][A-Za-z0-9_]*(?::-[^}]*)?\}/, 'variable.env'],
      [/[^\\"${]+/, 'string'],
      [/@escapes/, 'string.escape'],
      [/\\./, 'string.escape.invalid'],
      [/\$(?!\{)/, 'string'],
      [/\{(?!\{)/, 'string'],
      [/"/, 'string', '@pop'],
    ],

    stringSingle: [
      // \{{ is an escaped brace pair, not the start of a template or slot
      [/\\\{\{/, 'string.escape'],
      // Template expressions inside strings
      [/\{\{/, 'variable.template', '@templateExpressionInString'],
      // Environment variables inside strings
      [/\$\{[A-Za-z_][A-Za-z0-9_]*(?::-[^}]*)?\}/, 'variable.env'],
      [/[^\\'${]+/, 'string'],
      [/@escapes/, 'string.escape'],
      [/\\./, 'string.escape.invalid'],
      [/\$(?!\{)/, 'string'],
      [/\{(?!\{)/, 'string'],
      [/'/, 'string', '@pop'],
    ],

    multilineString: [
      ...textBodyRules({
        plain: '@plainFence',
        code: '@embeddedCode.$2',
        slot: '@templateInBlock',
      }),
      [/"""/, 'string', '@pop'],
      [/"/, 'string'],
    ],
    ...nestedStates(
      { plain: 'plainFence', code: 'embeddedCode', slot: 'templateInBlock', rest: 'templateRest' },
      /"""/,
      /(?=""")/
    ),

    // A long fence closes on a line that starts with the same number of quotes.
    fencedString: [
      [
        /^\s*("{4,})(?!")/,
        { cases: { '$1==$S2': { token: 'string', next: '@pop' }, '@default': 'string' } },
      ],
      // $S2 is the opening fence, the nested states keep it.
      ...textBodyRules({
        plain: '@fencedPlain.$S2',
        code: '@fencedCode.$S2.$2',
        slot: '@fencedSlot.$S2',
      }),
      [/"/, 'string'],
    ],
    ...nestedStates(
      { plain: 'fencedPlain', code: 'fencedCode', slot: 'fencedSlot', rest: 'fencedSlotRest.$S2' },
      /^\s*$S2(?!")/,
      /^(?=\s*$S2(?!"))/
    ),

    templateExpressionInString: slotRules('@templateExpressionRest'),

    templateExpressionRest: SLOT_REST_RULES,
  },
};

/**
 * PRS language configuration for Monaco editor.
 */
export const prsLanguageConfiguration: Monaco.languages.LanguageConfiguration = {
  comments: {
    lineComment: '#',
  },
  brackets: [
    ['{', '}'],
    ['[', ']'],
    ['(', ')'],
  ],
  autoClosingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"', notIn: ['string'] },
    { open: "'", close: "'", notIn: ['string'] },
    { open: '{{', close: '}}' },
  ],
  surroundingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
  folding: {
    markers: {
      start: /^\s*@[a-zA-Z_][a-zA-Z0-9_-]*\s*\{/,
      end: /^\s*\}/,
    },
  },
};

/**
 * PRS theme rules for proper syntax highlighting.
 */
export const prsThemeRules: Monaco.editor.ITokenThemeRule[] = [
  { token: 'keyword.directive', foreground: '818cf8', fontStyle: 'bold' },
  { token: 'identifier.directive', foreground: 'a78bfa' },
  { token: 'keyword', foreground: '93c5fd' },
  { token: 'string', foreground: 'a3e635' },
  { token: 'string.escape', foreground: 'facc15' },
  { token: 'comment', foreground: '6b7280', fontStyle: 'italic' },
  { token: 'number', foreground: 'f472b6' },
  { token: 'identifier', foreground: 'f8fafc' },
  { token: 'operator.replace', foreground: 'facc15', fontStyle: 'bold' },
  { token: 'operator.range', foreground: 'facc15' },
  { token: 'delimiter.list-marker', foreground: 'facc15' },
  { token: 'delimiter', foreground: '94a3b8' },
  { token: 'variable.template', foreground: 'f472b6', fontStyle: 'bold' },
  { token: 'variable.slot', foreground: 'f472b6', fontStyle: 'bold' },
  { token: 'variable.name', foreground: 'fb923c' },
  { token: 'variable.env', foreground: 'fbbf24' },
  { token: 'string.url', foreground: '67e8f9' },
  { token: 'string.fence', foreground: '64748b' },
];

/**
 * Register the PRS language with Monaco editor.
 */
export function registerPrsLanguage(monaco: typeof Monaco): void {
  // Check if already registered
  const languages = monaco.languages.getLanguages();
  if (languages.some((l: { id: string }) => l.id === PRS_LANGUAGE_ID)) {
    return;
  }

  // Register the language
  monaco.languages.register({
    id: PRS_LANGUAGE_ID,
    extensions: ['.prs'],
    aliases: ['PromptScript', 'prs'],
    mimetypes: ['text/x-promptscript'],
  });

  // Set language tokens
  monaco.languages.setMonarchTokensProvider(PRS_LANGUAGE_ID, prsLanguageDefinition);

  // Set language configuration
  monaco.languages.setLanguageConfiguration(PRS_LANGUAGE_ID, prsLanguageConfiguration);

  // Define custom theme with PRS-specific rules
  monaco.editor.defineTheme('prs-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: prsThemeRules,
    colors: {
      'editor.background': '#0f172a',
      'editor.foreground': '#f8fafc',
      'editor.lineHighlightBackground': '#1e293b',
      'editorCursor.foreground': '#6366f1',
      'editor.selectionBackground': '#334155',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#94a3b8',
    },
  });
}

/** The text behind a column, from the next line with more than spaces and a comment. */
function textBehind(model: Monaco.editor.ITextModel, line: number, column: number): string {
  let text = model.getLineContent(line).slice(column - 1);
  let next = line;
  while (/^\s*(?:#.*)?$/.test(text) && next < model.getLineCount()) {
    text = model.getLineContent(++next);
  }
  return text.trimStart();
}

/**
 * Get autocomplete suggestions for PRS.
 */
export function createPrsCompletionProvider(
  monaco: typeof Monaco
): Monaco.languages.CompletionItemProvider {
  return {
    triggerCharacters: ['@'],
    provideCompletionItems: (model: Monaco.editor.ITextModel, position: Monaco.Position) => {
      const word = model.getWordUntilPosition(position);
      const textBefore = model.getValueInRange({
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });
      // "@" is not a word character, so it has to be taken into the range by hand
      const hasAt = textBefore.charAt(textBefore.length - word.word.length - 1) === '@';
      const context = getCompletionContext(textBefore, textBefore.length);

      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: hasAt ? word.startColumn - 1 : word.startColumn,
        // The word until the cursor ends at it, the whole word is replaced
        endColumn: model.getWordAtPosition(position)?.endColumn ?? word.endColumn,
      };
      const rest = model.getLineContent(position.lineNumber).slice(range.endColumn - 1);
      // A brace or a separator can stand on a later line
      const behind = textBehind(model, position.lineNumber, range.endColumn);

      const { CompletionItemKind, CompletionItemInsertTextRule } = monaco.languages;
      const directives = (): Monaco.languages.CompletionItem[] =>
        EDITOR_CATALOGUE.map(({ name, description, snippet }) => ({
          label: `@${name}`,
          kind: CompletionItemKind.Keyword,
          // In front of other text the rest of a snippet would double it
          ...(rest.trim() || behind.startsWith('{')
            ? { insertText: `@${name}` }
            : {
                insertText: snippet,
                insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
              }),
          documentation: description,
          range,
        }));
      switch (context.kind) {
        case 'none':
        case 'path':
          return { suggestions: [] };
        case 'block':
          return {
            suggestions: BLOCK_TYPES.map((name) => ({
              label: name,
              kind: CompletionItemKind.Keyword,
              insertText: name,
              range,
            })),
          };
        case 'field': {
          const block = EDITOR_CATALOGUE.find((item) => item.name === context.block);
          const fields = context.scope === 'entry' ? block?.entryFields : block?.fields;
          const separator = hasFieldSeparator(behind) ? '' : ': ';
          const suggestions = Object.entries(fields ?? {}).map(([name, field]) => ({
            label: name,
            kind: CompletionItemKind.Field,
            insertText: `${name}${separator}`,
            detail: field.type,
            documentation: field.description,
            range,
          }));
          // A block can hold directives too, such as @header
          return { suggestions: [...suggestions, ...directives()] };
        }
        case 'directive':
          return { suggestions: directives() };
      }
    },
  };
}
