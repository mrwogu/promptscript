import { describe, expect, it } from 'vitest';
import { skillReferenceSources } from '../skill-references.js';

describe('skillReferenceSources', () => {
  it('orders the file that defines the skill before the block file', () => {
    const sources = skillReferenceSources({ __baseSource: '/r/a/SKILL.md' }, '/r/a');

    expect(sources).toEqual(['/r/a/SKILL.md', '/r/a']);
  });

  it('skips missing, empty and repeated files', () => {
    expect(skillReferenceSources({ __baseSource: '/r/p.prs' }, '/r/p.prs')).toEqual(['/r/p.prs']);
    expect(skillReferenceSources({ __baseSource: 1 }, '')).toEqual([]);
  });

  it('takes the file of @extend for a path that it added', () => {
    const skill = { __baseSource: '/r/a/SKILL.md', __referenceSources: { 'l.md': '/p/x.prs' } };

    expect(skillReferenceSources(skill, '/r/a', 'l.md')).toEqual(['/p/x.prs']);
    expect(skillReferenceSources(skill, '/r/a', 'r.md')).toEqual(['/r/a/SKILL.md', '/r/a']);
  });
});
