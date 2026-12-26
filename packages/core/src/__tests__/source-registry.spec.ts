import { describe, expect, it } from 'vitest';
import { extractRegistry } from '../utils/source-registry.js';

describe('extractRegistry', () => {
  it.each([
    ['@core/skills.prs', '@core'],
    ['@core', '@core'],
    ['/home/user/cache/@team/skills.prs', '@team'],
    [String.raw`C:\cache\@team\skills.prs`, '@team'],
    [String.raw`@core\skills.prs`, '@core'],
  ])('reads the registry folder of %s', (source, expected) => {
    expect(extractRegistry(source)).toBe(expected);
  });

  it.each(['./local.prs', '/home/user/project/skills.prs', 'relative/path.prs', ''])(
    'reads none of %s',
    (source) => {
      expect(extractRegistry(source)).toBeNull();
    }
  );
});
