/**
 * Monaco language definition for PromptScript (.prs) files.
 */

import type * as Monaco from 'monaco-editor';
import {
  BLOCK_TYPES,
  CONTEXTUAL_DIRECTIVES,
  CONTEXTUAL_OPERATION_DIRECTIVES,
  LATEST_SYNTAX_VERSION,
  type BlockTypeName,
} from '@promptscript/core';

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

interface DirectiveSnippet {
  documentation: string;
  /** What follows the directive name, in Monaco snippet syntax */
  body: string;
}

const textBlock = (placeholder: string): string => ` {\n  """\n  \${1:${placeholder}}\n  """\n}`;

const CONTROL_SNIPPETS: Record<string, DirectiveSnippet> = {
  meta: {
    documentation: 'Define metadata for the PromptScript file',
    body: ` {\n  id: "\${1:my-project}"\n  syntax: "${LATEST_SYNTAX_VERSION}"\n}`,
  },
  inherit: {
    documentation: 'Inherit from another PromptScript file',
    body: ' ./${1:base}',
  },
  use: {
    documentation: 'Import and merge directives from another file',
    body: ' ./${1:rules}',
  },
  extend: {
    documentation: 'Add to an inherited or imported block',
    body: ' ${1:standards} {\n  ${2:testing}: ["${3:Write unit tests}"]\n}',
  },
  override: {
    documentation: 'Replace a part of an inherited or imported block',
    body: ' ${1:standards.testing} {\n  ${2:framework}: "${3:Vitest}"\n}',
  },
  header: {
    documentation: 'Override a generated section title inside a block',
    body: ' "${1:Title}"',
  },
};

// The type makes a new block fail the build until it has a snippet
const BLOCK_SNIPPETS: Record<BlockTypeName, DirectiveSnippet> = {
  identity: {
    documentation: 'Define the AI identity/persona',
    body: textBlock('You are a helpful assistant.'),
  },
  context: {
    documentation: 'Provide contextual information',
    body: textBlock('Describe the project.'),
  },
  standards: {
    documentation: 'Define coding standards and guidelines',
    body: ' {\n  ${1:code}: ["${2:Use strict mode}"]\n}',
  },
  restrictions: {
    documentation: 'Define things the AI should NOT do',
    body: ' {\n  - "${1:Never commit secrets}"\n}',
  },
  knowledge: {
    documentation: 'Add reference documentation',
    body: textBlock('Facts which the AI should know.'),
  },
  shortcuts: {
    documentation: 'Define custom command shortcuts',
    body: ' {\n  "/${1:review}": "${2:Review the code}"\n}',
  },
  commands: {
    documentation: 'Alias of @shortcuts',
    body: ' {\n  "/${1:review}": "${2:Review the code}"\n}',
  },
  guards: {
    documentation: 'Define rules for matching files',
    body: ' {\n  ${1:api}: {\n    applyTo: ["${2:src/api/**}"]\n    content: """\n    ${3:Validate all input.}\n    """\n  }\n}',
  },
  params: {
    documentation: 'Declare configurable parameters',
    body: ' {\n  ${1:verbose}: boolean = ${2:false}\n}',
  },
  skills: {
    documentation: 'Define reusable skills',
    body: ' {\n  ${1:review}: {\n    description: "${2:Review code}"\n    content: """\n    ${3:Check for bugs.}\n    """\n  }\n}',
  },
  local: {
    documentation: 'Add private instructions which are not committed',
    body: textBlock('My local setup.'),
  },
  agents: {
    documentation: 'Define subagents',
    body: ' {\n  ${1:reviewer}: {\n    description: "${2:Review changes}"\n    content: """\n    ${3:You review code.}\n    """\n  }\n}',
  },
  workflows: {
    documentation: 'Define workflows',
    body: ' {\n  ${1:release}: {\n    description: "${2:Prepare a release}"\n    content: """\n    ${3:Run the tests.}\n    """\n  }\n}',
  },
  hooks: {
    documentation: 'Run a command on a lifecycle event',
    body: ' {\n  ${1:lint}: {\n    event: "${2:post-tool-use}"\n    matcher: "${3:Edit|Write}"\n    command: ["${4:pnpm}", "${5:lint}"]\n  }\n}',
  },
  mcpServers: {
    documentation: 'Configure MCP servers',
    body: ' {\n  ${1:tools}: {\n    transport: "stdio"\n    command: ["${2:node}", "${3:./server.mjs}"]\n  }\n}',
  },
  plugins: {
    documentation: 'Bundle skills, hooks and MCP servers',
    body: ' {\n  ${1:my-plugin}: {\n    description: "${2:What it adds}"\n    version: "1.0.0"\n  }\n}',
  },
  prompts: {
    documentation: 'Define a prompt with typed inputs',
    body: ' {\n  ${1:reply}: {\n    description: "${2:Answer a message}"\n    inputs: { ${3:message}: { type: "string" description: "${4:The message}" } }\n    user: "${5:Answer this:} {{input.${3:message}}}"\n  }\n}',
  },
  examples: {
    documentation: 'Provide example interactions',
    body: ' {\n  ${1:greeting}: {\n    input: """\n    ${2:Hello}\n    """\n    output: """\n    ${3:Hi, how can I help?}\n    """\n  }\n}',
  },
};

/**
 * Whether the cursor is at a place where no directive can be written: text block,
 * string, comment, or behind other characters as in an email address.
 */
function isInsideText(textBefore: string, hasAt: boolean): boolean {
  if ((textBefore.match(/"""/g)?.length ?? 0) % 2 === 1) return true;
  const line = textBefore.slice(textBefore.lastIndexOf('\n') + 1).replaceAll('"""', '');
  if (/^\s*#/.test(line) || (line.match(/"/g)?.length ?? 0) % 2 === 1) return true;
  return hasAt && /[^\s{}]@\w*$/.test(line);
}

/**
 * Get autocomplete suggestions for PRS.
 */
export function createPrsCompletionProvider(
  monaco: typeof Monaco
): Monaco.languages.CompletionItemProvider {
  const snippets = [...Object.entries(CONTROL_SNIPPETS), ...Object.entries(BLOCK_SNIPPETS)];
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
      if (isInsideText(textBefore, hasAt)) return { suggestions: [] };

      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: hasAt ? word.startColumn - 1 : word.startColumn,
        endColumn: word.endColumn,
      };

      const suggestions: Monaco.languages.CompletionItem[] = snippets.map(
        ([name, { documentation, body }]) => ({
          label: `@${name}`,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: `@${name}${body}`,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation,
          range,
        })
      );

      return { suggestions };
    },
  };
}
