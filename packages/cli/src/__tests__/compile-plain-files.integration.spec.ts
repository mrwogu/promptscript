import { describe, expect, it, vi } from 'vitest';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';
import { diffCommand } from '../commands/diff.js';

const FILES: Array<[string, string]> = [
  ['cline', '.clinerules'],
  ['goose', '.goosehints'],
  ['roo', '.roorules'],
  ['cursor:\n      version: legacy', '.cursorrules'],
  ['openhands', '.openhands/mcp_config.toml'],
];

const MARKER = /<!-- PromptScript |^# promptscript-generated: /m;

async function createProject(target: string, output = ''): Promise<void> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\ntargets:\n  - ${target}\nincludePromptScriptSkill: false\n${output}`
  );
}

// Only OpenHands gets a server: the JSON files of the other targets take no marker.
function project(target: string, text: string): Promise<void> {
  const servers =
    target === 'openhands'
      ? `@mcpServers { m: { transport: "stdio" command: ["${text}"] } }\n`
      : '';
  return write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.6.0" }\n@identity { """${text}""" }\n${servers}`
  );
}

/** The file as a release without a marker for it wrote it. */
const unmark = (content: string): string =>
  content.replace(/(?:<!-- PromptScript |# promptscript-generated: )[^\n]*\n+/, '');

useCompileHooks();

describe.each(FILES)('the file of %j', (target, file) => {
  it.each(['', 'output:\n  markers: static\n'])(
    'is rewritten after the source changes with %j',
    async (output) => {
      await createProject(target, output);
      await project(target, 'one');
      expect(await compile()).toBeUndefined();
      await project(target, 'two');

      expect(await compile()).toBeUndefined();
      expect(await compile({ check: true })).toBeUndefined();

      expect(await read(file)).toContain('two');
      expect(await read(file)).toMatch(MARKER);
    }
  );

  it('is refused when it is a file of the user, and the message names --force', async () => {
    await createProject(target);
    await project(target, 'one');
    await write(file, '# mine\n');

    expect(await compile()).toBe(1);

    expect(await read(file)).toBe('# mine\n');
    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain('--force');
  });

  it.each(['\n', '\r\n'])('of an earlier release is taken over, with %j', async (eol) => {
    await createProject(target);
    await project(target, 'one');
    await compile();
    await write(file, unmark(await read(file)).replaceAll('\n', eol));

    expect(await compile()).toBeUndefined();

    expect(await read(file)).toMatch(MARKER);
  });

  it.each(['', '  markers: static\n'])(
    'of an earlier release is taken over with a configured header and %j',
    async (markers) => {
      // Earlier releases added no header to a file without a marker.
      await createProject(target, markers ? `output:\n${markers}` : '');
      await project(target, 'one');
      await compile();
      const earlier = unmark(await read(file));
      await write(file, earlier);
      await write(
        'promptscript.yaml',
        `${await read('promptscript.yaml')}${markers ? '' : 'output:\n'}` +
          '  header: |\n    Do not touch.\n\n    Ask the team.\n'
      );
      vi.mocked(console.log).mockClear();
      await diffCommand({ format: 'json' });
      const report = vi.mocked(console.log).mock.calls.flat().join('\n');

      expect(await compile()).toBeUndefined();
      expect(await compile({ check: true })).toBeUndefined();

      expect(report).not.toContain('user-owned');
      expect(await read(file)).toMatch(MARKER);
    }
  );

  it('of an earlier release is refused when the source changed before the upgrade', async () => {
    await createProject(target);
    await project(target, 'one');
    await compile();
    await write(file, unmark(await read(file)));
    await project(target, 'two');

    expect(await compile()).toBe(1);
  });

  it('has no marker with markers none', async () => {
    await createProject(target, 'output:\n  markers: none\n');
    await project(target, 'one');

    expect(await compile()).toBeUndefined();

    expect(await read(file)).not.toMatch(MARKER);
  });
});

describe('a TOML file of an earlier release with a marker text in a value', () => {
  it('is taken over', async () => {
    const file = '.openhands/mcp_config.toml';
    const text = '# promptscript-generated: example';
    await createProject('openhands');
    await project('openhands', text);
    await compile();
    await write(file, unmark(await read(file)));

    expect(await compile()).toBeUndefined();

    const content = await read(file);
    expect(content).toMatch(/^# promptscript-generated: /);
    expect(content).toContain(`"${text}"`);
  });
});

describe('a configured header', () => {
  it('stays out of a TOML file', async () => {
    await createProject('openhands', 'output:\n  header: Do not touch.\n');
    await project('openhands', 'one');

    expect(await compile()).toBeUndefined();

    const content = await read('.openhands/mcp_config.toml');
    expect(content).toMatch(/^# promptscript-generated: /);
    expect(content).not.toContain('Do not touch.');
  });
});
