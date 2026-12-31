/**
 * Base ESLint configuration for all packages.
 * All package-level eslint.config.cjs files should extend this config.
 */
const { FlatCompat } = require('@eslint/eslintrc');
const js = require('@eslint/js');
const tseslint = require('@typescript-eslint/eslint-plugin');
const tsparser = require('@typescript-eslint/parser');
const nxPlugin = require('@nx/eslint-plugin');

/**
 * Module boundary rules enforce the dependency architecture:
 *
 * ┌─────────────────────────────────────────────────────────────────┐
 * │                        PromptScript                             │
 * ├─────────────────────────────────────────────────────────────────┤
 * │                                                                 │
 * │  ┌──────────┐    ┌──────────┐    ┌───────────┐    ┌──────────┐  │
 * │  │  core    │───▶│  parser  │───▶│ resolver  │───▶│validator │  │
 * │  └──────────┘    └──────────┘    └───────────┘    └──────────┘  │
 * │       │                                                  │      │
 * │       │              ┌───────────┐                       │      │
 * │       └─────────────▶│ compiler  │◀──────────────────────┘      │
 * │                      └─────┬─────┘                              │
 * │                            │                                    │
 * │                      ┌───────────┐                              │
 * │                      │formatters │                              │
 * │                      └─────┬─────┘                              │
 * │                            │                                    │
 * │                      ┌──────────┐                               │
 * │                      │   cli    │                               │
 * │                      └──────────┘                               │
 * │                      ┌───────────┐                              │
 * │                      │ telemetry │                              │
 * │                      └───────────┘                              │
 * │                                                                 │
 * └─────────────────────────────────────────────────────────────────┘
 */
const moduleBoundaryRules = [
  // Core has no dependencies - it's the foundation
  {
    sourceTag: 'scope:core',
    onlyDependOnLibsWithTags: [],
  },
  // Telemetry is a Node-only leaf with no workspace dependencies
  {
    sourceTag: 'scope:telemetry',
    onlyDependOnLibsWithTags: [],
  },
  // Server is a Node-only leaf with no workspace dependencies
  {
    sourceTag: 'scope:server',
    onlyDependOnLibsWithTags: [],
  },
  // Runtime is a published leaf with no workspace dependencies
  {
    sourceTag: 'scope:runtime',
    onlyDependOnLibsWithTags: [],
  },
  // Parser depends only on core
  {
    sourceTag: 'scope:parser',
    onlyDependOnLibsWithTags: ['scope:core'],
  },
  // Resolver depends on core and parser
  {
    sourceTag: 'scope:resolver',
    onlyDependOnLibsWithTags: ['scope:core', 'scope:parser'],
  },
  // Validator depends only on core
  {
    sourceTag: 'scope:validator',
    onlyDependOnLibsWithTags: ['scope:core'],
  },
  // Importer depends on core and parser (for roundtrip validation)
  {
    sourceTag: 'scope:importer',
    onlyDependOnLibsWithTags: ['scope:core', 'scope:parser'],
  },
  // Formatters depends only on core
  {
    sourceTag: 'scope:formatters',
    onlyDependOnLibsWithTags: ['scope:core'],
  },
  // Eval depends on core, validator (the dataset scan reuses validator rules) and runtime
  // (rendering and the provider request mappers)
  {
    sourceTag: 'scope:eval',
    onlyDependOnLibsWithTags: ['scope:core', 'scope:validator', 'scope:runtime'],
  },
  // Language server analyses the text of one file, it never compiles
  {
    sourceTag: 'scope:language-server',
    onlyDependOnLibsWithTags: ['scope:core', 'scope:parser', 'scope:resolver', 'scope:validator'],
  },
  // Compiler depends on core, resolver, validator, formatters
  {
    sourceTag: 'scope:compiler',
    onlyDependOnLibsWithTags: [
      'scope:core',
      'scope:resolver',
      'scope:validator',
      'scope:formatters',
    ],
  },
  // CLI (app) can depend on everything
  {
    sourceTag: 'type:app',
    onlyDependOnLibsWithTags: [
      'scope:core',
      'scope:parser',
      'scope:resolver',
      'scope:validator',
      'scope:compiler',
      'scope:formatters',
      'scope:browser-compiler',
      'scope:importer',
      'scope:server',
      'scope:telemetry',
      'scope:runtime',
      'scope:eval',
      'scope:language-server',
    ],
  },
  // Browser compiler depends on core, parser, validator, formatters
  {
    sourceTag: 'scope:browser-compiler',
    onlyDependOnLibsWithTags: ['scope:core', 'scope:parser', 'scope:validator', 'scope:formatters'],
  },
  // Playground depends on browser-compiler, formatters (for types), core (for target catalog)
  // and parser (for completion)
  {
    sourceTag: 'scope:playground',
    onlyDependOnLibsWithTags: [
      'scope:browser-compiler',
      'scope:formatters',
      'scope:core',
      'scope:parser',
    ],
  },
];

/**
 * Creates the base ESLint config for a package.
 * @param {string} baseDirectory - The __dirname of the package's eslint.config.cjs
 * @returns {Array} ESLint flat config array
 */
function createBaseConfig(baseDirectory) {
  const compat = new FlatCompat({
    baseDirectory,
    recommendedConfig: js.configs.recommended,
  });

  return [
    js.configs.recommended,
    ...compat.extends('plugin:@typescript-eslint/recommended'),
    {
      files: ['**/*.ts', '**/*.tsx'],
      languageOptions: {
        parser: tsparser,
        parserOptions: {
          project: ['./tsconfig.lib.json', './tsconfig.spec.json'],
        },
      },
      plugins: {
        '@typescript-eslint': tseslint,
        '@nx': nxPlugin,
      },
      rules: {
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
        '@nx/enforce-module-boundaries': [
          'error',
          {
            enforceBuildableLibDependency: true,
            allow: [],
            depConstraints: moduleBoundaryRules,
          },
        ],
      },
    },
    {
      files: ['**/*.spec.ts', '**/*.test.ts'],
      rules: {
        '@typescript-eslint/no-explicit-any': 'off',
      },
    },
    {
      files: ['**/*.json'],
      plugins: {
        '@nx': nxPlugin,
      },
      rules: {
        '@nx/dependency-checks': [
          'error',
          {
            ignoredFiles: [
              '{projectRoot}/eslint.config.{js,cjs,mjs,ts,cts,mts}',
              '{projectRoot}/vite.config.{js,ts,mjs,mts}',
              '{projectRoot}/vitest.config.{js,ts,mjs,mts}',
            ],
            ignoredDependencies: [
              'vitest',
              '@nx/vite',
              'path-browserify',
              'chokidar',
              'ora',
              'commander',
              'yaml',
              // Optional peer of the runtime: the app passes the namespace, so nothing imports it
              '@opentelemetry/api',
            ],
          },
        ],
      },
      languageOptions: {
        parser: require('jsonc-eslint-parser'),
      },
    },
    {
      ignores: ['dist/**', 'node_modules/**', 'eslint.config.cjs'],
    },
  ];
}

module.exports = { createBaseConfig };
