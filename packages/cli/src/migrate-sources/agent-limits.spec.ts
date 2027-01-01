import { describe, expect, it } from 'vitest';
import { targetsWithoutLimits } from './agent-limits.js';

describe('targetsWithoutLimits', () => {
  it('knows that GitHub Copilot keeps an empty list of tools', () => {
    const targets = targetsWithoutLimits({ tools: [] });

    expect(targets).toContain('claude');
    expect(targets).not.toContain('github');
  });

  it.each([[[]], [undefined], [null], ['']])(
    'takes disallowedTools with the value %j for no limit',
    (disallowedTools) => {
      expect(targetsWithoutLimits({ disallowedTools })).toEqual([]);
    }
  );

  it.each([[['Bash']], ['Bash']])(
    'names each target which does not write %j',
    (disallowedTools) => {
      expect(new Set(targetsWithoutLimits({ disallowedTools }))).toEqual(
        new Set(['github', 'cursor', 'factory', 'codex', 'opencode', 'augment', 'amp'])
      );
    }
  );
});
