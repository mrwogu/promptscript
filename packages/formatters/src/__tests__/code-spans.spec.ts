import { describe, expect, it } from 'vitest';
import { escapeOutsideCode, escapeOutsideCodeSpans } from '../code-spans.js';

describe('escapeOutsideCodeSpans', () => {
  it.each([
    ['text', '__a__ in src/*', String.raw`\_\_a\_\_ in src/\*`],
    ['a code span', '`__a__` __b__', '`__a__` \\_\\_b\\_\\_'],
    ['escaped backticks', '\\`__a__\\`', '\\`\\_\\_a\\_\\_\\`'],
    ['a span behind an escaped backslash', '\\\\`__a__`', '\\\\`__a__`'],
    ['three backslashes', '\\\\\\`__a__`', '\\\\\\`\\_\\_a\\_\\_`'],
    ['a backslash inside a span', '`a\\` __b__', '`a\\` \\_\\_b\\_\\_'],
    ['the rest of a run behind an escaped backtick', '\\```__a__``', '\\```__a__``'],
    ['a backslash at the end', '__a__\\', '\\_\\_a\\_\\_\\'],
  ])('reads %s', (_name, text, expected) => {
    expect(escapeOutsideCodeSpans(text)).toBe(expected);
  });
});

describe('escapeOutsideCode', () => {
  it.each([
    ['a span over two lines', 'Call `a\n__b__ c` __d__', 'Call `a\n__b__ c` \\_\\_d\\_\\_'],
    ['a span in a list item', '- Call `a\n  __b__` now', '- Call `a\n  __b__` now'],
    ['a span over two quoted lines', '> Call `a\n> __b__`', '> Call `a\n> __b__`'],
    ['a backtick before a blank line', 'a ` b\n\n__c__ ` d', 'a ` b\n\n\\_\\_c\\_\\_ ` d'],
    ['a backtick before a list item', 'a ` b\n- __c__ ` d', 'a ` b\n- \\_\\_c\\_\\_ ` d'],
    ['a backtick in a list item', '- a ` b\n- __c__ ` d', '- a ` b\n- \\_\\_c\\_\\_ ` d'],
    ['a backtick in a heading', '# a ` b\n__c__ ` d', '# a ` b\n\\_\\_c\\_\\_ ` d'],
    ['a backtick before a heading', 'a ` b\n# __c__ ` d', 'a ` b\n# \\_\\_c\\_\\_ ` d'],
    ['a backtick before a quote', 'a ` b\n> __c__ ` d', 'a ` b\n> \\_\\_c\\_\\_ ` d'],
    ['a backtick in a table row', '| a ` |\n| __c__ ` |', '| a ` |\n| \\_\\_c\\_\\_ ` |'],
    ['a backtick before a rule', 'a ` b\n---\n__c__ ` d', 'a ` b\n---\n\\_\\_c\\_\\_ ` d'],
    [
      'a backtick around a code block',
      'a ` b\n```\n__x__\n```\n__c__ ` d',
      'a ` b\n```\n__x__\n```\n\\_\\_c\\_\\_ ` d',
    ],
  ])('reads %s', (_name, text, expected) => {
    expect(escapeOutsideCode(text)).toBe(expected);
  });
});
