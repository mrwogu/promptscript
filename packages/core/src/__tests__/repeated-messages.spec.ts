import { describe, expect, it } from 'vitest';
import { withoutRepeated } from '../repeated-messages.js';

const FIRST = {
  ruleId: 'PS4002',
  message: 'Same.',
  location: { file: 'one.prs', line: 1, column: 1 },
};

describe('withoutRepeated', () => {
  it('should keep the first of equal messages', () => {
    const kept = withoutRepeated([FIRST, { ...FIRST }]);

    expect(kept).toHaveLength(1);
    expect(kept[0]).toBe(FIRST);
  });

  it('should keep messages of another rule, text or place, in their order', () => {
    const messages = [
      FIRST,
      { ...FIRST, ruleId: 'PS4003' },
      { ...FIRST, message: 'Other.' },
      { ...FIRST, location: { file: 'two.prs', line: 1, column: 1 } },
      { ...FIRST, location: undefined },
    ];

    expect(withoutRepeated(messages)).toEqual(messages);
  });
});
