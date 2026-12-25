import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PathReference } from '@promptscript/core';
import { FileLoader } from '../loader.js';

const loader = new FileLoader({
  registryPath: resolve('/cache/registry'),
  localPath: resolve('/work/project/.promptscript'),
});

const relativeRef = (raw: string): PathReference => ({
  type: 'PathReference',
  raw,
  segments: raw.split('/').filter((segment) => segment !== '.' && segment !== '..'),
  isRelative: true,
  loc: { file: 'x.prs', line: 1, column: 1, offset: 0 },
});

const FILE = resolve('/cache/registry/@org/base.prs');

describe('a relative import of a registry file outside the project', () => {
  it('reads a file of the registry', () => {
    expect(loader.resolveRef(relativeRef('./mid'), FILE)).toBe(
      resolve('/cache/registry/@org/mid.prs')
    );
  });

  it.each(['../../secret', '../../../work/project/notes'])('does not leave it with %s', (raw) => {
    expect(() => loader.resolveRef(relativeRef(raw), FILE)).toThrow(
      /Path traversal outside the registry/
    );
  });
});
