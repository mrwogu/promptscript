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

  it('should not depend on the order of the location fields', () => {
    const reordered = { ...FIRST, location: { column: 1, line: 1, file: 'one.prs' } };

    expect(withoutRepeated([FIRST, reordered])).toEqual([FIRST]);
  });

  it('should keep messages of another rule, text or place, in their order', () => {
    const messages = [
      FIRST,
      { ...FIRST, ruleId: 'PS4003' },
      { ...FIRST, message: 'Other.' },
      { ...FIRST, location: { file: 'two.prs', line: 1, column: 1 } },
      { ...FIRST, location: { ...FIRST.location, line: 2 } },
      { ...FIRST, location: { ...FIRST.location, column: 2 } },
      { ...FIRST, location: { ...FIRST.location, offset: 5 } },
      { ...FIRST, location: undefined },
    ];

    expect(withoutRepeated(messages)).toEqual(messages);
  });
});
