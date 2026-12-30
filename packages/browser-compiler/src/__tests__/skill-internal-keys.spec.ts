import { describe, expect, it, vi } from 'vitest';
import type { Logger } from '@promptscript/core';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';

describe('internal keys of a skill in the browser', () => {
  it.each([
    '@skills { s: { description: "d" __outputDir: "other" } }',
    '@inherit ./base\n@extend skills.s { __outputDir: "other" }',
    '@inherit ./base\n@override skills.s.__outputDir { """other""" }',
    '@inherit ./base\n@override skills.s.__outputDir { """other""" }\n@use ./other as skills',
    '@inherit ./middle',
  ])('should ignore the key and warn: %s', async (source) => {
    // Arrange
    const logger: Logger = { warn: vi.fn(), verbose: vi.fn(), debug: vi.fn() };
    const fs = new VirtualFileSystem({
      'project.prs': `${META}\n${source}\n`,
      'other.prs': `${META}\n@context { """C""" }\n`,
      'middle.prs': `${META}\n@skills { s: { description: "d" __outputDir: "other" } }\n`,
      'base.prs': `${META}\n@skills { s: { description: "d" } }\n`,
    });

    // Act
    const { ast, errors } = await new BrowserResolver({ fs, logger }).resolve('project.prs');

    // Assert
    expect(errors).toEqual([]);
    const skills = ast?.blocks.find((block) => block.name === 'skills');
    expect(skills?.content).toMatchObject({ properties: { s: { description: 'd' } } });
    expect(skills?.content).not.toHaveProperty('properties.s.__outputDir');
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('The key "__outputDir" at')
    );
  });
});
