import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoppedProjects } from './stopped-projects.js';

describe('the projects which were stopped', () => {
  const all = (): boolean => true;
  let stopped: StoppedProjects;

  beforeEach(() => {
    vi.useFakeTimers();
    stopped = new StoppedProjects(1000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should wait for a file of the project', () => {
    stopped.add('a');
    vi.advanceTimersByTime(5000);
    stopped.want((root) => root === 'b');
    const before = stopped.waitOf('a');

    stopped.want(all);

    expect([before, stopped.waitOf('a'), stopped.waitOf('b')]).toEqual([Infinity, 0, 0]);
  });

  it('should wait only for the pause when the project was changed while it ran', () => {
    stopped.add('a', true);

    expect(stopped.waitOf('a')).toBe(1000);
  });

  it('should wait longer after each stop, up to a limit', () => {
    const waits = Array.from({ length: 7 }, () => {
      stopped.add('a');
      stopped.want(all);
      return stopped.waitOf('a');
    });

    expect(waits).toEqual([1000, 2000, 4000, 8000, 16_000, 16_000, 16_000]);
  });

  it('should begin again after the project worked', () => {
    stopped.add('a');
    stopped.add('a');

    stopped.delete('a');
    const worked = stopped.waitOf('a');
    stopped.add('a');
    stopped.want(all);

    expect([worked, stopped.waitOf('a')]).toEqual([0, 1000]);
  });
});
