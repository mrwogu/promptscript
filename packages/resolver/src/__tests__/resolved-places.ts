import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { CanonicalProgram, ValueNode } from '@promptscript/core';
import { afterAll, expect } from 'vitest';
import { Resolver } from '../resolver.js';

export interface ResolvedPlaces {
  canonicalAst: CanonicalProgram;
  /** The file and line of each string in the fields of the blocks, by its value. */
  places: Record<string, string>;
}

/**
 * A function which writes the files to a temporary directory and resolves `project.prs` without
 * errors. The directories are removed after the suite which calls this.
 */
export function usePlaces(): (files: Record<string, string>) => Promise<ResolvedPlaces> {
  const directories: string[] = [];

  afterAll(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  return async (files) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-places-'));
    directories.push(root);
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(root, name), content);
    }
    const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });
    const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));
    expect(errors).toEqual([]);

    const places: Record<string, string> = {};
    const collect = (node: ValueNode): void => {
      if (node.type === 'ObjectValueNode') node.fields.forEach((field) => collect(field.value));
      else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
      else if (node.type === 'ScalarValueNode') {
        places[String(node.value)] = `${basename(node.loc.file)}:${node.loc.line}`;
      }
    };
    for (const block of canonicalAst!.blocks) {
      for (const entry of block.body.entries) {
        if (entry.type === 'FieldEntry') collect(entry.value);
      }
    }
    return { canonicalAst: canonicalAst!, places };
  };
}
