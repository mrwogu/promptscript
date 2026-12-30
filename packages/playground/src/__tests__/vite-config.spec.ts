import { describe, expect, it } from 'vitest';
import config from '../../vite.config.js';

describe('playground Vite aliases', () => {
  it.each(['serve', 'build'] as const)('aliases node-prefixed imports on %s', async (command) => {
    const { resolve } = await config({ command, mode: 'development' });
    const alias = resolve?.alias as Record<string, string>;

    expect(alias['node:fs']).toBe(alias['fs']);
    expect(alias['node:path']).toBe(alias['path']);
  });
});
