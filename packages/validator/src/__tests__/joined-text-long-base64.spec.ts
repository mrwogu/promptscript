import { describe, expect, it } from 'vitest';
import { appendText } from '@promptscript/core';
import type { Program, TextContent } from '@promptscript/core';
import { obfuscatedContent } from '../rules/obfuscated-content.js';

const EXTERNAL = '/cache/registries/github.com/org/repo/v1/base.prs';
const OWN = 'project.prs';
const BLOB = 'kJ8vQ2mZr5Tn1XpL9aBcD3eFgH7iJkLmNoPqRsTuVwXyZ0123456789AbCdEfGh+/Zq';

const text = (value: string, file: string, line: number): TextContent => ({
  type: 'TextContent',
  value,
  loc: { file, line, column: 1 },
});

/** `file:line` of each warning about the text. */
function warnings(content: TextContent, scanExternalContent = false): string[] {
  const loc = content.loc;
  const ast: Program = {
    type: 'Program',
    uses: [],
    extends: [],
    loc,
    blocks: [{ type: 'Block', name: 'identity', content, loc }],
  };
  const found: string[] = [];
  obfuscatedContent.validate({
    ast,
    config: { externalRoots: ['/cache/registries'], scanExternalContent },
    report: ({ location }) => found.push(`${location!.file}:${location!.line}`),
  });
  return found;
}

describe('the long Base64 warning on a joined text', () => {
  const own = (value: string): TextContent => text(value, OWN, 5);
  const external = (value: string): TextContent => text(value, EXTERNAL, 2);

  it.each<[string, TextContent, string[]]>([
    ['own base and imported extend', appendText(own(BLOB), external('More')), [`${OWN}:5`]],
    ['imported base and own extend', appendText(external('Base'), own(BLOB)), [`${OWN}:5`]],
    ['both parts', appendText(external(BLOB), own(BLOB)), [`${OWN}:5`]],
    ['only the imported part', appendText(external(BLOB), own('More')), []],
    ['only imported parts', appendText(external(BLOB), external('More')), []],
    ['an imported text', external(BLOB), []],
    ['an own text', own(BLOB), [`${OWN}:5`]],
  ])('names the file and line of the part which has the text: %s', (_name, content, expected) => {
    expect(warnings(content)).toEqual(expected);
  });

  it('names the first part when imported content is scanned too', () => {
    expect(warnings(appendText(external(BLOB), own(BLOB)), true)).toEqual([`${EXTERNAL}:2`]);
  });
});
