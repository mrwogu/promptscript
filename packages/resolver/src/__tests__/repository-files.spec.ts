import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registryBoundOf } from '../repository-files.js';

describe('registryBoundOf', () => {
  let project: string;

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'prs-repository-files-'));
  });
  afterEach(() => {
    rmSync(project, { recursive: true, force: true });
  });

  it('should set no bound for a registry folder of the project which is not there', () => {
    const registry = join(project, 'registry');

    expect(registryBoundOf(join(registry, 'base.prs'), registry, project)).toBeUndefined();
  });

  it('should set no bound for a plain registry folder of the project', () => {
    const registry = join(project, 'registry');
    mkdirSync(registry);

    expect(registryBoundOf(join(registry, 'base.prs'), registry, project)).toBeUndefined();
  });
});
