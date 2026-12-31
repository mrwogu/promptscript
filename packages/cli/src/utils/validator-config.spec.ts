import { describe, expect, it } from 'vitest';
import type { PromptScriptConfig } from '@promptscript/core';
import { buildValidatorConfig } from './validator-config.js';

describe('buildValidatorConfig', () => {
  it('drops skipPolicies from the config and keeps the other validation settings', () => {
    // Arrange
    const policies = [{ name: 'approved', kind: 'registry-allowlist', allowed: ['@core'] }];
    const validation = { skipPolicies: true, requiredGuards: ['safety'] };
    const config = {
      id: 'app',
      syntax: '1.6.0',
      targets: ['claude'],
      validation,
      policies,
    } as unknown as PromptScriptConfig;

    // Act
    const validator = buildValidatorConfig(config);

    // Assert
    expect(validator).toEqual({
      requiredGuards: ['safety'],
      policies,
      targets: [{ name: 'claude' }],
    });
    expect(validator).not.toHaveProperty('skipPolicies');
    expect(validation.skipPolicies).toBe(true);
  });

  it('passes governance and releases on, so policies can check roles and environments', () => {
    // Arrange
    const governance = { roles: { legal: ['@acme/legal'] }, dataClasses: ['pii'] };
    const releases = { environments: ['staging', 'prod'] };
    const config = {
      id: 'app',
      syntax: '1.6.0',
      targets: [],
      governance,
      releases,
    } as unknown as PromptScriptConfig;

    // Act
    const validator = buildValidatorConfig(config);

    // Assert
    expect(validator.governance).toBe(governance);
    expect(validator.releases).toBe(releases);
  });

  it('returns only the policies and targets when the config has no validation block', () => {
    // Arrange
    const config = { id: 'app', syntax: '1.6.0', targets: [] } as unknown as PromptScriptConfig;

    // Act
    const validator = buildValidatorConfig(config);

    // Assert
    expect(validator).toEqual({ policies: undefined, targets: [] });
  });

  it('passes the targets with their filters on, also over a field of the config', () => {
    // Arrange
    const config = {
      id: 'app',
      syntax: '1.8.0',
      targets: ['claude', { cursor: { includeSkills: ['s'] } }, { factory: { enabled: false } }],
      validation: { targets: [] },
    } as unknown as PromptScriptConfig;

    // Act
    const { targets } = buildValidatorConfig(config);

    // Assert
    expect(targets?.map(({ name }) => name)).toEqual(['claude', 'cursor']);
    expect(targets?.[1]).toMatchObject({ includeSkills: ['s'] });
  });
});
