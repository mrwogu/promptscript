import { describe, expect, it } from 'vitest';
import {
  escapeOutsideCode,
  escapeOutsideCodeSpans,
  escapePairsOutsideCodeSpans,
} from '../code-spans.js';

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
    [
      'a backtick in a table row',
      '| a ` |\n|--|\n| __c__ ` |',
      '| a ` |\n|--|\n| \\_\\_c\\_\\_ ` |',
    ],
    ['lines with pipes that are no table', '| a ` |\n| __c__ ` |', '| a ` |\n| __c__ ` |'],
    ['a backtick before a rule', 'a ` b\n---\n__c__ ` d', 'a ` b\n---\n\\_\\_c\\_\\_ ` d'],
    ['a lone backtick in a quote', '> quote ` lone\n>\n> `__q__`', '> quote ` lone\n>\n> `__q__`'],
    ['a lone backtick in a quoted list', '> - a ` b\n> - `__c__`', '> - a ` b\n> - `__c__`'],
    ['a lone backtick before a quoted heading', '> `q\n> # h\n> `__a__`', '> `q\n> # h\n> `__a__`'],
    [
      'a code block in a quote',
      '> ```\n> __a__\n>\n> __b__\n> ```\n> __c__',
      '> ```\n> __a__\n>\n> __b__\n> ```\n> \\_\\_c\\_\\_',
    ],
    [
      'a quote in a quote',
      '> a ` b\n> > `__c__`\n> __d__',
      '> a ` b\n> > `__c__`\n> \\_\\_d\\_\\_',
    ],
    [
      'text below code in a quote',
      '> a\n>\n>     code `\n    x `__b__`',
      '> a\n>\n>     code `\n    x `__b__`',
    ],
    [
      'code below code in a quote',
      '> a\n>\n>     code\n    __b__',
      '> a\n>\n>     code\n    __b__',
    ],
    ['code below a heading in a nested quote', '> > # a\n    __b__', '> > # a\n    __b__'],
    ['code below a heading in a quoted list', '> - # a\n    __b__', '> - # a\n    __b__'],
    ['a backtick in a heading of a list item', '- # a ` b\n  `__c__`', '- # a ` b\n  `__c__`'],
    [
      'lines with pipes directly below a quote',
      '> q\na ` | b\n--|--\n__c__ ` | d',
      '> q\na ` | b\n--|--\n__c__ ` | d',
    ],
    ['a span that ends on an unquoted line', '> Call `a\n__b__`', '> Call `a\n__b__`'],
    ['text behind a quote', '> a ` b\n\n`__c__`', '> a ` b\n\n`__c__`'],
    [
      'a table without outer pipes',
      'a | b\n--|--\nx ` | `__y__`\nz | `__w__`',
      'a | b\n--|--\nx ` | `__y__`\nz | `__w__`',
    ],
    [
      'text before and behind a table',
      't ` u\na | `__b__`\n:-|-:\n__c__ | d\n\n`__e__`',
      't ` u\na | `__b__`\n:-|-:\n\\_\\_c\\_\\_ | d\n\n`__e__`',
    ],
    [
      'a table with outer pipes',
      '| a ` | `__b__` |\n|---|---|\n| `__c__` | __d__ |',
      '| a ` | `__b__` |\n|---|---|\n| `__c__` | \\_\\_d\\_\\_ |',
    ],
    ['an escaped pipe in a cell', '| `a \\| __b__` |', '| `a \\| __b__` |'],
    ['a rule', 'a\n\n___\n\nb', 'a\n\n___\n\nb'],
    ['a rule with CRLF', 'a\r\n\r\n___\r\n\r\nb', 'a\r\n\r\n___\r\n\r\nb'],
    ['a rule in a list item', '- a\n- ___\n1. _ _ __', '- a\n- ___\n1. _ _ __'],
    ['a rule in a nested list item', '- - ____', '- - ____'],
    ['text behind underscores in a list item', '- ___ a\n- ___a', '- \\_\\_\\_ a\n- \\_\\_\\_a'],
    [
      'indented code in a list item',
      '- a\n\n      icode __x__\n\n      __y__\n- __z__',
      '- a\n\n      icode __x__\n\n      __y__\n- \\_\\_z\\_\\_',
    ],
    ['indented code with a tab', '- a\n\n		__x__', '- a\n\n		__x__'],
    [
      'indented code outside a list',
      'a\n\n    __x__\n\nb __y__',
      'a\n\n    __x__\n\nb \\_\\_y\\_\\_',
    ],
    [
      'indented text that is not code',
      'a\n    __x__\n- b\n      __y__',
      'a\n    \\_\\_x\\_\\_\n- b\n      \\_\\_y\\_\\_',
    ],
    [
      'a backtick around a code block',
      'a ` b\n```\n__x__\n```\n__c__ ` d',
      'a ` b\n```\n__x__\n```\n\\_\\_c\\_\\_ ` d',
    ],
  ])('reads %s', (_name, text, expected) => {
    expect(escapeOutsideCode(text)).toBe(expected);
  });

  it.each(['', '> '])('should read very many lines behind "%s"', (prefix) => {
    const text = `${prefix}some __a__\n`.repeat(150_000);

    const result = escapeOutsideCode(text);

    expect(result.split('\n')).toHaveLength(150_001);
    expect(result).not.toContain('__a__');
  });
});

describe('escapePairsOutsideCodeSpans', () => {
  it.each([
    [
      'a name with an underscore inside',
      'last __init_subclass__',
      String.raw`last \_\_init_subclass\_\_`,
    ],
    [
      'two names',
      '__init_subclass__ and __init__',
      String.raw`\_\_init_subclass\_\_ and \_\_init\_\_`,
    ],
    ['a lone `__`', '__dirname and src/*', String.raw`__dirname and src/\*`],
    ['a lone `__` on each line', '__dirname\n__filename', '__dirname\n__filename'],
    ['three runs', '__a_b__c__', String.raw`\_\_a_b\_\_c\_\_`],
    ['text between two runs', '__bold text__', String.raw`\_\_bold text\_\_`],
    ['names next to punctuation', '(__a_b__), "__c__".', String.raw`(\_\_a_b\_\_), "\_\_c\_\_".`],
    [
      'text that is escaped already',
      String.raw`\_\_init_subclass\_\_ src/\*`,
      String.raw`\_\_init_subclass\_\_ src/\*`,
    ],
    ['a run of three', '___a___', String.raw`\_\_\_a\_\_\_`],
    ['an escaped underscore before a run', String.raw`\__a_b__`, String.raw`\__a_b__`],
    ['code', '`__a_b__` __c_d__', '`__a_b__` \\_\\_c_d\\_\\_'],
  ])('reads %s', (_name, text, expected) => {
    expect(escapePairsOutsideCodeSpans(text)).toBe(expected);
  });
});
