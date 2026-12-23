import { describe, expect, it } from 'vitest';
import type { Program, SourceLocation } from '@promptscript/core';
import { blockedPatterns } from '../rules/blocked-patterns.js';
import { suspiciousUrls } from '../rules/suspicious-urls.js';
import type { RuleContext, ValidationMessage, ValidationRule, ValidatorConfig } from '../types.js';
import { createTestProgram } from './object-block-helper.js';

const at = (file: string): SourceLocation => ({ file, line: 1, column: 1 });

/** A program whose only text joins a harmless part with one which holds `text`. */
function joined(text: string): Program {
  const content = {
    type: 'TextContent',
    value: `one\n\n${text}`,
    loc: {
      ...at('project.prs'),
      parts: [
        { text: 'one', loc: at('project.prs') },
        { text, loc: at('base.prs') },
      ],
    },
  };
  return createTestProgram({
    blocks: [
      { type: 'Block', name: 'identity', content: content as unknown as never, loc: at('a.prs') },
    ],
  });
}

function reportedFiles(
  rule: ValidationRule,
  ast: Program,
  config: ValidatorConfig = {}
): Array<string | undefined> {
  const messages: Array<Omit<ValidationMessage, 'ruleId' | 'ruleName' | 'severity'>> = [];
  const context: RuleContext = { ast, config, report: (message) => messages.push(message) };
  rule.validate(context);
  return messages.map((message) => message.location?.file);
}

describe('findings of PS010 in a joined text', () => {
  it.each([
    'http://example.org/a',
    'https://bit.ly/x',
    'https://example.org/?token=abc123',
    'https://xn--pple-43d.com/login',
    'https://xn--80ak6aa92e.com',
    'https://gооgle.com/login',
    'https://exаmple-host.org/a',
  ])('should name the part which holds %s', (url) => {
    const files = reportedFiles(suspiciousUrls, joined(url));

    expect(files.length).toBeGreaterThan(0);
    expect(new Set(files)).toEqual(new Set(['base.prs']));
  });
});

describe('a custom pattern which matches punctuation alone', () => {
  it('should report where the match starts', () => {
    const files = reportedFiles(blockedPatterns, joined('a . b'), {
      blockedPatterns: [String.raw`\.\s+`],
    });

    expect(files).toEqual(['base.prs']);
  });
});
