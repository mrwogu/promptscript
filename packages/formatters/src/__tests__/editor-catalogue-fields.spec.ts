import { describe, expect, it } from 'vitest';
import { EDITOR_CATALOGUE } from '@promptscript/core';
import { BaseFormatter } from '../base-formatter.js';
import { MCP_SERVER_FIELDS } from '../mcp-helpers.js';
import { PLUGIN_FIELDS } from '../plugin-helpers.js';

function keys(block: string, scope: 'fields' | 'entryFields'): string[] {
  return Object.keys(EDITOR_CATALOGUE.find((item) => item.name === block)?.[scope] ?? {});
}

describe('editor catalogue fields', () => {
  it.each([
    ['mcpServers', MCP_SERVER_FIELDS],
    ['plugins', PLUGIN_FIELDS],
  ])('offers every key of @%s which the formatters read', (block, fields) => {
    expect(keys(block, 'entryFields')).toEqual(expect.arrayContaining(Object.keys(fields)));
  });

  it('offers every @context key which has its own rendering', () => {
    // `tech-stack` is the old spelling of `techStack`
    const rendered = [...BaseFormatter['CONTEXT_RENDERED_KEYS']].filter((k) => k !== 'tech-stack');

    expect(keys('context', 'fields')).toEqual(expect.arrayContaining(rendered));
  });
});
