import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { describeYamlError } from '@promptscript/core';

const DUMMY = 'dummy-value';

/** Every error code of the installed `yaml`, from its type declaration. */
function installedCodes(): string[] {
  const entry = createRequire(import.meta.url).resolve('yaml');
  const types = readFileSync(join(dirname(entry), 'errors.d.ts'), 'utf-8');
  const union = /export type ErrorCode = ([^;]+);/.exec(types)![1]!;
  return [...union.matchAll(/'([A-Z0-9_]+)'/g)].map((match) => match[1]!);
}

describe('reason of a YAML error', () => {
  it.each(installedCodes())('does not quote the line of the file for %s', (code) => {
    const error = { code, message: `Odd ${DUMMY}: ${DUMMY}`, linePos: [{ line: 2, col: 3 }] };

    const reason = describeYamlError(error);

    expect(reason).not.toContain(DUMMY);
    expect(reason).toMatch(/ at line 2, column 3$/);
    // A code of a new `yaml` release needs its own reason
    if (code !== 'IMPOSSIBLE') expect(reason).not.toMatch(/^the YAML syntax is not valid/);
  });

  it('gives a generic reason for an unknown code', () => {
    const error = { code: 'NEW_CODE', message: `New: ${DUMMY}` };

    expect(describeYamlError(error, 'at line 1, column 1')).toBe(
      'the YAML syntax is not valid at line 1, column 1'
    );
  });

  it.each([
    `description: | https://user:${DUMMY}@example.com`,
    `a: "\\q ${DUMMY}"`,
    `a: !${DUMMY} x`,
    `a: !e!${DUMMY} x`,
    `%TAG ${DUMMY}\n---\na: 1`,
    `%${DUMMY}\n---\na: 1`,
    `a: [${DUMMY}`,
    `a: ${DUMMY}: b`,
    `${DUMMY}: 1\n${DUMMY}: 2`,
    `a: @${DUMMY}`,
    `a: &x *${DUMMY}`,
    `> ${DUMMY}`,
    `>\t${DUMMY}`,
    `|- : '${DUMMY}`,
    `| @${DUMMY}`,
    `>\r{${DUMMY}}`,
    `description: > ${DUMMY}`,
    `description: >\t${DUMMY}`,
    `description: |- : '${DUMMY}`,
    `description: | @${DUMMY}`,
    `description: >\r{${DUMMY}}`,
  ])('does not quote the line of the file: %s', (source) => {
    const document = parseDocument(source);
    const problems = [...document.errors, ...document.warnings];

    expect(problems.length).toBeGreaterThan(0);
    for (const problem of problems) expect(describeYamlError(problem)).not.toContain(DUMMY);
  });

  it('leaves out the name of an unresolved alias', () => {
    const document = parseDocument(`a: *${DUMMY}`);
    let thrown: unknown;

    try {
      document.toJS();
    } catch (error) {
      thrown = error;
    }

    expect(describeYamlError(thrown)).toBe(
      'Unresolved alias (the anchor must be set before the alias)'
    );
  });
});
