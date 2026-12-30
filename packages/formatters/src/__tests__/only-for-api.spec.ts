import { normalizeProgram, type Program } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import { getFormatter, listFormatters } from '../index.js';
import type { FormatterOutput } from '../types.js';

const loc = { file: 'project.prs', line: 1, column: 1 };

/** Every kind of entry for one target, each with the text SECRET. */
function program(target: string): Program {
  const fields = { description: 'SECRET', content: 'SECRET', onlyFor: [target] };
  const blocks = {
    guards: { g: { ...fields, applyTo: ['**/*'] } },
    skills: { s: fields },
    agents: { a: fields },
    shortcuts: { '/c': { ...fields, prompt: true } },
    mcpServers: { m: { transport: 'stdio', command: ['SECRET'], onlyFor: [target] } },
    hooks: { h: { event: 'stop', command: ['SECRET'], onlyFor: [target] } },
  };
  return {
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
}

const textOf = ({ content, additionalFiles = [] }: FormatterOutput): string =>
  [content, ...additionalFiles.map(textOf)].join('\n');

describe('a formatter which is called directly', () => {
  it.each(listFormatters())('filters the entries of %s', (name) => {
    const formatter = getFormatter(name);
    const other = name === 'claude' ? 'cursor' : 'claude';

    for (const options of [undefined, { version: 'full' }]) {
      const run = (input: Program): string => {
        try {
          return textOf(formatter.format(input, options));
        } catch (error) {
          // A target without this version
          return String(error);
        }
      };
      expect(run(program(other))).not.toContain('SECRET');
      expect(run(program(name))).not.toContain('onlyFor');
    }
  });

  it('writes the entries of its own target, also for a canonical program', () => {
    const cursor = getFormatter('cursor');
    const full = { version: 'full' };

    expect(textOf(cursor.format(program('cursor'), full))).toContain('SECRET');
    expect(
      textOf(cursor.formatCanonical!(normalizeProgram(program('claude')), full))
    ).not.toContain('SECRET');
  });
});
