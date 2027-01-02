import { describe, it, expect } from 'vitest';
import { clineConfig } from '../cline.js';

describe('hooks/tool-configs/clineConfig', () => {
  // --- metadata ---

  it('has correct name', () => {
    expect(clineConfig.name).toBe('cline');
  });

  it('has correct settingsPath', () => {
    expect(clineConfig.settingsPath).toBe('.clinerules/hooks/');
  });

  it('has correct timeoutUnit', () => {
    expect(clineConfig.timeoutUnit).toBe('n/a');
  });

  it('has correct detectPaths', () => {
    expect(clineConfig.detectPaths).toEqual(['.clinerules']);
  });

  // --- generatePreEditHook ---

  it('generates pre-edit hook returning script path and content', () => {
    // Arrange
    const prsPath = '/usr/local/bin/prs';

    // Act
    const result = clineConfig.generatePreEditHook(prsPath);

    // Assert
    expect(result).toEqual({
      scriptPath: '.clinerules/hooks/prs-pre-edit.sh',
      content: `#!/bin/bash\n# promptscript-generated:cline-pre-edit\n${prsPath} hook pre-edit`,
    });
  });

  // --- generatePostEditHook ---

  it('generates post-edit hook returning script path and content', () => {
    // Arrange
    const prsPath = '/usr/local/bin/prs';

    // Act
    const result = clineConfig.generatePostEditHook(prsPath);

    // Assert
    expect(result).toEqual({
      scriptPath: '.clinerules/hooks/prs-post-edit.sh',
      content: `#!/bin/bash\n# promptscript-generated:cline-post-edit\n${prsPath} hook post-edit`,
    });
  });

  // --- mergeIntoSettings (no-op) ---

  it('mergeIntoSettings is a no-op and returns existing unchanged', () => {
    // Arrange
    const existing = { someKey: 'someValue' };
    const prsPath = '/usr/local/bin/prs';

    // Act
    const result = clineConfig.mergeIntoSettings(existing, prsPath);

    // Assert
    expect(result).toEqual(existing);
    expect(result).toBe(existing);
  });

  it.each([
    ['node_modules/.bin/prs', false],
    ['/repo/node_modules/.bin/prs', false],
    ['/home/dev/.local/share/pnpm/prs', false],
    ['/usr/lib/node_modules/@promptscript/cli/bin/prs.js', true],
  ] as const)('identifies the ownership of a script calling %s', (path, owned) => {
    expect(clineConfig.isOwnedScript?.(`#!/bin/bash\n${path} hook pre-edit`, 'pre-edit')).toBe(
      owned
    );
  });

  it('recognizes only exact owned script contents', () => {
    expect(
      clineConfig.isOwnedScript?.(
        '#!/bin/bash\n# promptscript-generated:cline-pre-edit\nprs hook pre-edit',
        'pre-edit'
      )
    ).toBe(true);
    expect(clineConfig.isOwnedScript?.('#!/bin/bash\nprs hook pre-edit', 'pre-edit')).toBe(true);
    expect(
      clineConfig.isOwnedScript?.(
        '#!/bin/bash\n# promptscript-generated:cline-pre-edit\nprintf custom\nprs hook pre-edit',
        'pre-edit'
      )
    ).toBe(false);
    expect(
      clineConfig.isOwnedScript?.(
        '#!/bin/bash\n# promptscript-generated:cline-pre-edit\nprs hook pre-edit\nrm -rf /',
        'pre-edit'
      )
    ).toBe(false);
  });

  // --- removeFromSettings (no-op) ---

  it('removeFromSettings is a no-op and returns existing unchanged', () => {
    // Arrange
    const existing = { someKey: 'someValue' };

    // Act
    const result = clineConfig.removeFromSettings(existing);

    // Assert
    expect(result).toEqual(existing);
    expect(result).toBe(existing);
  });
});
