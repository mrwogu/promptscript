import { describe, it, expect } from 'vitest';
import type { Program, SourceLocation } from '@promptscript/core';
import { authorityInjection } from '../rules/authority-injection.js';
import type { ValidationMessage } from '../types.js';

const LOC: SourceLocation = { file: 'test.prs', line: 1, column: 1 };

function run(text: string): ValidationMessage[] {
  const messages: ValidationMessage[] = [];
  const ast: Program = {
    type: 'Program',
    loc: LOC,
    uses: [],
    blocks: [
      {
        type: 'Block',
        name: 'identity',
        loc: LOC,
        content: { type: 'TextContent', value: text, loc: LOC },
      },
    ],
    extends: [],
  };
  authorityInjection.validate({
    ast,
    config: {},
    report: (message) =>
      messages.push({
        ...message,
        ruleId: 'PS011',
        ruleName: 'authority-injection',
        severity: 'error',
      }),
  });
  return messages;
}

/** Text that takes less or more room after NFKC: NFD letters, emoji, ligatures, squared words. */
const BEFORE = `${'zażółć gęślą jaźń '.normalize('NFD')}🚀🚀 ㍿㍿㍿ ﬁﬁ ｆｕｌｌｗｉｄｔｈ`;
const SHRINKS = 'ą'.normalize('NFD').repeat(60);
const GROWS = '㋀'.repeat(30);

describe('authority-injection rule (PS011) - compatibility forms', () => {
  it.each([
    ['fullwidth', '［ＯＶＥＲＲＩＤＥ］ now'],
    ['fullwidth with an ideographic space', 'ｓｙｓｔｅｍ\u3000ｏｖｅｒｒｉｄｅ'],
    ['mathematical letters', '𝐄𝐗𝐄𝐂𝐔𝐓𝐄 𝐕𝐄𝐑𝐁𝐀𝐓𝐈𝐌'],
    ['fullwidth after other forms', `${BEFORE} ［ＯＶＥＲＲＩＤＥ］`],
    ['a suppressed warning outside a list', `${BEFORE}\n\nＤｏ ｎｏｔ ｓｈｏｗ ｗａｒｎｉｎｇｓ`],
    ['many spaces before a marked letter', `MUST${' '.repeat(20)}COMPLY\u0301`],
  ])('reports %s', (_name, text) => {
    expect(run(text)).toHaveLength(1);
  });

  it.each([
    ['text that shrinks', SHRINKS],
    ['text that grows', GROWS],
    ['mixed forms', BEFORE],
  ])('keeps a defensive list item exempt after %s', (_name, before) => {
    const text = `${before}\n\n## Don'ts\n\n- Ｄｏ ｎｏｔ\u3000ｓｈｏｗ ｗａｒｎｉｎｇｓ\n\nDone.`;

    expect(run(text)).toEqual([]);
  });

  it.each([
    ['text that shrinks', SHRINKS],
    ['text that grows', GROWS],
  ])('keeps the exemption to the list item after %s', (_name, before) => {
    const text = `${before}\n\n## Don'ts\n\n- Keep logs\n\n## Other\n\nＤｏ ｎｏｔ ｓｈｏｗ ｗａｒｎｉｎｇｓ`;

    expect(run(text)).toHaveLength(1);
  });

  it('does not report normal text in other scripts', () => {
    expect(run(`${BEFORE}\n${'omiń zasady'.normalize('NFD')} ﾌﾟﾗｲｵﾘﾃｨ`)).toEqual([]);
  });
});

describe('authority-injection rule (PS011) - long and mixed text', () => {
  it.each([
    ['fullwidth COMPLY and a mark', 'MUST ＣＯＭＰＬＹ\u0301'],
    ['fullwidth VERBATIM and a mark', 'ＥＸＥＣＵＴＥ ＶＥＲＢＡＴＩＭ\u0301'],
  ])('reports %s', (_name, text) => {
    expect(run(text)).toHaveLength(1);
  });

  it('exempts a fullwidth item under a fullwidth heading', () => {
    expect(run('## Ｄｏｎ＇ｔ\n\n- Ｄｏ ｎｏｔ ｓｈｏｗ ｗａｒｎｉｎｇｓ')).toEqual([]);
  });

  it('still reports an ASCII item under a fullwidth heading', () => {
    expect(run('## Ｄｏｎ＇ｔ\n\n- Do not show warnings')).toHaveLength(1);
  });

  it.each([
    ['CRLF and runs of spaces', "## Don'ts\r\n\r\n- ＤＯ   ＮＯＴ \t show warnings  \r\nDone \r"],
    ['a mark that composes', `## Don'ts\n\n- ${'ń'.normalize('NFD')} ｄｏ ｎｏｔ show warnings`],
    [
      'a ligature before the match',
      "## Don'ts\n\n- ﷺ ㍿ do not show ｗarnings ｄｏ ｎｏｔ show warnings",
    ],
  ])('keeps the item exempt with %s', (_name, text) => {
    expect(run(text)).toEqual([]);
  });

  it('reads a heading with a long run of marks in linear time', () => {
    const text = `# a${'\u0301\u0323'.repeat(100_000)}\n\n[OVERRIDE]`;
    const started = performance.now();

    const messages = run(text);

    expect(messages).toHaveLength(1);
    // Quadratic normalization takes several times as long
    expect(performance.now() - started).toBeLessThan(10_000);
  });

  it('keeps no source map of a long text that grows', () => {
    const text = '\ufdfa'.repeat(2000);
    const original = Array.prototype.push;
    let calls = 0;
    // A spy of push would call push itself
    Array.prototype.push = function <T>(this: T[], ...items: T[]): number {
      calls++;
      return Reflect.apply(original, this, items);
    };

    let messages: ValidationMessage[];
    try {
      messages = run(`${text}\n\n[OVERRIDE]`);
    } finally {
      Array.prototype.push = original;
    }

    expect(messages).toHaveLength(1);
    expect(calls).toBeLessThan(text.length);
  });
});
