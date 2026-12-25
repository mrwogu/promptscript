/**
 * The content path of a skill gives the same text as in the resolver of the CLI, whose specs of
 * `extend-skill-content` hold the same cases.
 */
import type { ObjectContent, Program, Value } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const APPEND = (text: string): string => `@extend skills.demo.content { """${text}""" }\n`;
const declared = (content = ''): string => `@skills { demo: { description: "d" ${content} } }\n`;

const CASES: [string, string, string][] = [
  [
    'after a quoted string of a block',
    `${declared()}@extend skills.demo { content: "B" }\n${APPEND('P')}`,
    'B\n\nP',
  ],
  ['after a declared quoted string', `${declared('content: "B"')}${APPEND('P')}`, 'B\n\nP'],
  [
    'twice without a declared content',
    `${declared()}${APPEND('ONE')}${APPEND('TWO')}`,
    'ONE\n\nTWO',
  ],
];

function skillText(ast: Program | null): string {
  const skills = ast!.blocks.find((block) => block.name === 'skills')!.content as ObjectContent;
  const content = (skills.properties['demo'] as Record<string, Value>)['content'];
  return (typeof content === 'string' ? content : (content as { value: string }).value).trim();
}

describe.each(['1.0.0', '1.6.0'])('content path parity with syntax %s', (syntax) => {
  it.each(CASES)('appends %s', async (_name, body, expected) => {
    const source = `@meta { id: "p" syntax: "${syntax}" }\n${body}`;
    const resolver = new BrowserResolver({
      fs: new VirtualFileSystem({ 'project.prs': source }),
    });

    const result = await resolver.resolve('project.prs');

    expect(result.errors).toEqual([]);
    expect(skillText(result.canonicalAst as unknown as Program)).toBe(expected);
  });
});
