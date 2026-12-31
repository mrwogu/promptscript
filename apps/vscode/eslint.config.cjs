const { createBaseConfig } = require('../../eslint.base.config.cjs');

module.exports = [
  ...createBaseConfig(__dirname),
  { ignores: ['dist/**', '.vscode-test/**'] },
  {
    files: ['**/*.ts'],
    languageOptions: { parserOptions: { project: ['./tsconfig.json'] } },
  },
  {
    // The build and smoke scripts run on Node.js without a compile step
    files: ['**/*.{mjs,cjs}'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        require: 'readonly',
        exports: 'writable',
        setTimeout: 'readonly',
      },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
];
