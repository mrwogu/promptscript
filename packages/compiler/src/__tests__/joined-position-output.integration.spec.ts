import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { FormatterRegistry } from '@promptscript/formatters';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const KEYS = ['config', 'git', 'documentation', 'diagrams', 'typescript'];

const FIELDS = KEYS.map((key) => `  ${key}: """from base"""`);
const EXTENDS = KEYS.map((key) => `@extend standards.${key} { """from project""" }`);
const BASE = [META, '@standards {', ...FIELDS, '}', ''].join('\n');
const PROJECT = [META, '@inherit ./base', ...EXTENDS, ''].join('\n');

afterEach(removeTempProjects);

describe('the output of a text joined from two files', () => {
  it.each(FormatterRegistry.list())('should not print its parts for %s', async (target) => {
    const root = createTempProject({ 'base.prs': BASE, 'project.prs': PROJECT });
    const compiler = createProjectCompiler(root, [target]);

    const result = await compiler.compile(join(root, 'project.prs'));

    for (const output of result.outputs.values()) {
      expect(output.content).not.toContain('parts');
    }
  });
});
