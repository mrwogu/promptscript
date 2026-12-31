import { describe, expect, it } from 'vitest';
import { isAgentIncluded, isSkillIncluded } from '../target-filters.js';

describe('target filters', () => {
  it('lets every entry through without a filter', () => {
    expect(isSkillIncluded('s')).toBe(true);
    expect(isAgentIncluded('a')).toBe(true);
    expect(isSkillIncluded('s', { includeSkills: true })).toBe(true);
    expect(isAgentIncluded('a', { includeAgents: true, excludeAgents: [] })).toBe(true);
  });

  it('leaves out what a filter does not name', () => {
    expect(isSkillIncluded('s', { includeSkills: false })).toBe(false);
    expect(isSkillIncluded('s', { includeSkills: ['other'] })).toBe(false);
    expect(isSkillIncluded('s', { includeSkills: ['s'] })).toBe(true);
    expect(isAgentIncluded('a', { includeAgents: false })).toBe(false);
    expect(isAgentIncluded('a', { includeAgents: ['b'] })).toBe(false);
    expect(isAgentIncluded('a', { includeAgents: ['a'], excludeAgents: ['a'] })).toBe(false);
  });

  it('knows an agent by its source name and by its file name', () => {
    expect(isAgentIncluded('team.reviewer', { includeAgents: ['team-reviewer'] })).toBe(true);
    expect(isAgentIncluded('team.reviewer', { excludeAgents: ['team.reviewer'] })).toBe(false);
  });
});
