import { afterAll, describe, expect, it } from 'vitest';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { compilePrompt, removeTempProjects } from './temp-project.js';

const TEXT = [
  '- No history rewrites:',
  '  - on main',
  '- No recursive removal:',
  '',
  '  ```sh',
  '  rm -r build',
  '',
  '  ls',
  '  ```',
  '- No secrets.',
].join('\n');

const compile = (text: string, name: string): Promise<string> =>
  compilePrompt(`@restrictions {\n  """\n${text}\n  """\n  - "No force."\n}`, 'restrictions', name);

afterAll(removeTempProjects);

describe('a text in @restrictions', () => {
  it.each(Object.keys(BUILTIN_FORMATTERS))('keeps code and nested items in %s', async (name) => {
    const output = await compile(TEXT, name);

    expect(output).toContain(TEXT);
    expect(output).toMatch(/^- No secrets\.\n+- No force\.$/m);
  });

  it.each(Object.keys(BUILTIN_FORMATTERS))('is one item for each line in %s', async (name) => {
    const output = await compile('No force.\n\n- No lies.\nNo "tricks".', name);

    expect(output).toMatch(/^- No force\.\n- No lies\.\n- No "tricks"\.$/m);
  });

  it.each(Object.keys(BUILTIN_FORMATTERS))(
    'keeps a block below a lone Never in %s',
    async (name) => {
      const text = '- Never\n  - force\n  - lie\n- Never\n  ```sh\n  rm\n  ```';

      const output = await compile(text, name);

      expect(output).toContain(text);
    }
  );

  it.each(Object.keys(BUILTIN_FORMATTERS))('has no empty item for dashes in %s', async (name) => {
    const output = await compile('No a.\n---\n\n    ---\nNo b.', name);

    expect(output).toMatch(/^- No a\.\n- No b\.$/m);
  });
});
