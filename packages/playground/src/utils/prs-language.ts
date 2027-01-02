/**
 * Monaco language definition for PromptScript (.prs) files.
 */

import type * as Monaco from 'monaco-editor';
import {
  BLOCK_TYPES,
  CONTEXTUAL_DIRECTIVES,
  CONTEXTUAL_OPERATION_DIRECTIVES,
} from '@promptscript/core';
import { getCompletions, type CompletionEntry } from '@promptscript/parser/editor';
import { FENCE_LANGUAGES, diffThemeRules, registerDiffLanguage } from './fence-languages';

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

/**
 * A whole run of backticks, and a whole name. They give nothing back, because a rule which
 * tries every shorter run is slow on a long line.
 */
const TICKS = '(`{3,})(?!`)';
const NAME_END = String.raw`(?![\w+#.-])`;

/** Fenced code hands its body to a language of Monaco. `info` is the rest of the line. */
function codeFenceRules(code: string, info: string): Rules {
  const named = Object.entries(FENCE_LANGUAGES).map(
    ([id, names]): Monaco.languages.IMonarchLanguageRule => [
      new RegExp(`${TICKS}(${names.join('|')})${NAME_END}${info}`),
      { token: 'string.fence', next: code, nextEmbedded: id },
    ]
  );
  // Monaco knows more languages by their own name, an unknown one has no colours
  return [
    ...named,
    [
      new RegExp(String.raw`${TICKS}([\w+#.-]+)${NAME_END}${info}`),
      { token: 'string.fence', next: code, nextEmbedded: '$2' },
    ],
  ];
}

/**
 * Rules shared by both text block forms. `character` is one of the text beside backticks,
 * the closing quotes of the text are none.
 */
function textBodyRules({ plain, code, slot }: NestedStates, character: string): Rules {
  const info = `${character}*$`;
  return [
    // Backticks around code in one line open no fence
    [new RegExp(`${TICKS}${character}+\`{3,}`), 'string'],
    ...codeFenceRules(code, info),
    [new RegExp(TICKS + info), 'string.fence', plain],
    [/`+/, 'string'],
    // \{{ is an escaped brace pair, not the start of a template or slot
    [/\\\{\{/, 'string.escape'],
    [/\{\{/, 'variable.template', slot],
    // Environment variables inside multiline strings
    [/\$\{[A-Za-z_][A-Za-z0-9_]*(?::-[^}]*)?\}/, 'variable.env'],
    [/[^"{$`\\]+/, 'string'],
    [/\\/, 'string'],
    [/\$(?!\{)/, 'string'],
    [/\{(?!\{)/, 'string'],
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
 * `closer` consumes those quotes, `ahead` stops in front of them. `ticks` is the opening
 * code fence, only a line of at least as many backticks ends the code. Monaco takes one `^`
 * away when it looks for the end of embedded code, the second one keeps it from trying
 * every place of the line.
 */
function nestedStates(
  names: NestedStates & { rest: string },
  closer: RegExp,
  ahead: RegExp,
  ticks: string
): Record<string, Rules> {
  const close: Monaco.languages.IMonarchLanguageRule = [closer, 'string', '@popall'];
  const codeEnd = new RegExp(String.raw`^^[ \t]*${ticks}\`*[ \t]*(?:$|${ahead.source})`);
  return {
    [names.plain]: [
      close,
      [codeEnd, 'string.fence', '@pop'],
      [/[^`"]+/, 'string'],
      [/[`"]/, 'string'],
    ],
    [names.code]: [
      [codeEnd, { token: 'string.fence', next: '@pop', nextEmbedded: '@pop' }],
      [ahead, { token: '', next: '@pop', nextEmbedded: '@pop' }],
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
      ...textBodyRules(
        {
          plain: '@plainFence.$1',
          code: '@embeddedCode.$1',
          slot: '@templateInBlock',
        },
        '(?:(?!""")[^`])'
      ),
      [/"""/, 'string', '@pop'],
      [/"/, 'string'],
    ],
    ...nestedStates(
      { plain: 'plainFence', code: 'embeddedCode', slot: 'templateInBlock', rest: 'templateRest' },
      /"""/,
      /(?=""")/,
      '$S2'
    ),

    // A long fence closes on a line that starts with the same number of quotes.
    fencedString: [
      [
        /^[ \t]*("{4,})(?!")/,
        { cases: { '$1==$S2': { token: 'string', next: '@pop' }, '@default': 'string' } },
      ],
      // $S2 is the opening fence, the nested states keep it.
      ...textBodyRules(
        {
          plain: '@fencedPlain.$S2.$1',
          code: '@fencedCode.$S2.$1',
          slot: '@fencedSlot.$S2',
        },
        '[^`]'
      ),
      [/"/, 'string'],
    ],
    ...nestedStates(
      { plain: 'fencedPlain', code: 'fencedCode', slot: 'fencedSlot', rest: 'fencedSlotRest.$S2' },
      /^[ \t]*$S2(?!")/,
      /^^(?=[ \t]*$S2(?!"))/,
      '$S3'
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
  ...diffThemeRules,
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

  registerDiffLanguage(monaco);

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

/**
 * Get autocomplete suggestions for PRS, the same ones as the VS Code extension has.
 */
export function createPrsCompletionProvider(
  monaco: typeof Monaco
): Monaco.languages.CompletionItemProvider {
  return {
    // A dot comes behind the block of an `@extend`
    triggerCharacters: ['@', '.'],
    provideCompletionItems: (model: Monaco.editor.ITextModel, position: Monaco.Position) => {
      const { CompletionItemKind, CompletionItemInsertTextRule } = monaco.languages;
      const kinds: Record<CompletionEntry['kind'], Monaco.languages.CompletionItemKind> = {
        directive: CompletionItemKind.Keyword,
        field: CompletionItemKind.Field,
        value: CompletionItemKind.EnumMember,
        block: CompletionItemKind.Module,
        entry: CompletionItemKind.Reference,
      };
      const entries = getCompletions(model.getValue(), model.getOffsetAt(position), {
        snippets: true,
      });
      // The entries of one place replace the same word
      let replaced: { start: number; end: number; range: Monaco.IRange } | undefined;
      const rangeOf = ({ start, end }: CompletionEntry): Monaco.IRange => {
        if (replaced?.start === start && replaced.end === end) return replaced.range;
        const from = model.getPositionAt(start);
        const to = model.getPositionAt(end);
        const range = {
          startLineNumber: from.lineNumber,
          startColumn: from.column,
          endLineNumber: to.lineNumber,
          endColumn: to.column,
        };
        replaced = { start, end, range };
        return range;
      };
      return {
        suggestions: entries.map((entry) => {
          return {
            label: entry.label,
            kind: kinds[entry.kind],
            insertText: entry.insertText,
            ...(entry.isSnippet && {
              insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
            }),
            documentation: { value: entry.documentation },
            range: rangeOf(entry),
            ...(entry.detail !== undefined && { detail: entry.detail }),
            ...(entry.filterText !== undefined && { filterText: entry.filterText }),
            ...(entry.sortText !== undefined && { sortText: entry.sortText }),
          };
        }),
      };
    },
  };
}
