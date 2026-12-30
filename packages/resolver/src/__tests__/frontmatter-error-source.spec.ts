import { describe, expect, it, vi } from 'vitest';
import { parseMarkdownFrontmatter, parseSkillMd } from '../skills.js';

const skill = (line: string): string => `---\nname: demo\n${line}\n---\n\nBody\n`;

describe('error of invalid YAML frontmatter', () => {
  it.each([
    ['a parse error', 'description: see https://user:dummy-value@example.com: now'],
    ['an unresolved alias', 'description: *dummy-value'],
    ['an unresolved tag', 'description: !dummy-value x'],
    ['text after a folded block mark', '> dummy-value'],
    ['a tab after a folded block mark', '>\tdummy-value'],
    ['a quote after a literal block mark', "|- : 'dummy-value"],
    ['a reserved character after a block mark', '| @dummy-value'],
    ['a carriage return after a block mark', '>\r{dummy-value}'],
  ])('does not quote the line of the file for %s', (_name, line) => {
    let message = '';

    try {
      parseSkillMd(skill(line), 'SKILL.md');
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/^Invalid YAML frontmatter: YAML /);
    expect(message).not.toContain('dummy-value');
  });

  it('does not quote the line of the file in the warning', () => {
    const logger = { verbose: vi.fn(), debug: vi.fn(), warn: vi.fn() };

    parseMarkdownFrontmatter(
      skill('description: see https://user:dummy-value@example.com: now'),
      'agent.md',
      logger
    );

    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/not valid YAML \(.*at line 3, column \d+\)/)
    );
    expect(logger.warn.mock.calls[0]![0]).not.toContain('dummy-value');
  });
});
