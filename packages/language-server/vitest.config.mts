import { defineConfig } from 'vitest/config';
import { packageTestConfig } from '../../vitest.projects.mjs';

export default defineConfig(() =>
  packageTestConfig({ name: 'language-server', root: __dirname, integrationSpecs: [] })
);
