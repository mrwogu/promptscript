import { KNOWN_TARGETS, TARGET_DEFINITIONS, type Program, type Value } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import { getFormatter } from '../index.js';
import type { FormatterOutput } from '../types.js';

const loc = { file: 'project.prs', line: 1, column: 1 };
const text = { description: 'D', content: 'C' };
const blocks: Record<string, Record<string, Value>> = {
  guards: { entry: { ...text, applyTo: ['**/*.ts'] } },
  skills: { entry: text },
  agents: { entry: text },
  shortcuts: { '/entry': { ...text, prompt: true } },
  mcpServers: { entry: { transport: 'stdio', command: ['x'] } },
  hooks: { entry: { event: 'stop', command: ['x'] } },
};
const program: Program = {
  type: 'Program',
  uses: [],
  extends: [],
  blocks: Object.entries(blocks).map(([name, properties]) => ({
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc },
    loc,
  })),
  loc,
};

const pathsOf = ({ path, omit, additionalFiles = [] }: FormatterOutput): string[] => [
  ...(omit ? [] : [path]),
  ...additionalFiles.flatMap(pathsOf),
];

describe('readPaths of the target catalog', () => {
  it.each(KNOWN_TARGETS.filter((name) => TARGET_DEFINITIONS[name].family !== 'prompt'))(
    'has every file which %s writes in one of its versions',
    (name) => {
      const { versions, readPaths } = TARGET_DEFINITIONS[name];
      const written = Object.keys(versions).flatMap((version) =>
        pathsOf(getFormatter(name).format(program, { version }))
      );

      const known = written.map((path) => path.replace('entry', '<name>'));
      expect(readPaths).toEqual(expect.arrayContaining(known));
    }
  );

  it('has files which the tool reads and the target does not write', () => {
    expect(TARGET_DEFINITIONS.cursor.readPaths).toContain('AGENTS.md');
    for (const name of ['neovate', 'kode', 'openhands'] as const) {
      expect(TARGET_DEFINITIONS[name].readPaths).toContain('CLAUDE.md');
    }
    expect(TARGET_DEFINITIONS.claude.readPaths).not.toContain('AGENTS.md');
  });
});
