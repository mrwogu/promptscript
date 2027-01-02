import { dirname, resolve } from 'node:path';
import {
  FILE_PATH_KEY,
  FILE_VALUES_KEY,
  isTextContent,
  reconcileBlockBody,
} from '@promptscript/core';
import type { Block, BlockBody, Program, Value } from '@promptscript/core';
import { isRecord as isObjectRecord } from './skill-prs-fields.js';

interface SavedSkill {
  readonly value: Value;
  readonly resolved: Value;
  readonly registry: string;
  readonly entry?: BlockBody['entries'][number];
}

/** Registry fallbacks of an inherited file, with the declarations before they were read. */
export type RegistrySkillSnapshots = Map<string, SavedSkill>;

const saved = new WeakMap<Program, RegistrySkillSnapshots>();

function isRecord(value: unknown): value is Record<string, Value> {
  return isObjectRecord(value) && !isTextContent(value);
}

function skillsBlock(program: Program): Block | undefined {
  return program.blocks.find(
    (block) =>
      block.name === 'skills' &&
      (block.content.type === 'ObjectContent' || block.content.type === 'MixedContent')
  );
}

function properties(block: Block | undefined): Record<string, Value> {
  const content = block?.content;
  return content && (content.type === 'ObjectContent' || content.type === 'MixedContent')
    ? content.properties
    : {};
}

function fileOf(skill: unknown): string | undefined {
  if (!isRecord(skill)) return undefined;
  const known = skill[FILE_VALUES_KEY];
  if (isRecord(known) && typeof known[FILE_PATH_KEY] === 'string') return known[FILE_PATH_KEY];
  const content = skill['content'];
  if (isTextContent(content) && content.loc.file.endsWith('SKILL.md')) return content.loc.file;
  return undefined;
}

function entryOf(block: Block | undefined, name: string): BlockBody['entries'][number] | undefined {
  return block?.canonicalBody?.entries.find(
    (entry) => entry.type === 'FieldEntry' && entry.name === name
  );
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Remember the registry fallbacks which a file inherits without changing their source. */
export function carryRegistryFallbacks(
  target: RegistrySkillSnapshots | undefined,
  parent: Program,
  child: Program,
  registryPath: string
): void {
  if (!target) return;
  const snapshots = saved.get(parent);
  for (const [name, snapshot] of snapshots ?? []) {
    if (takesImportedSkill(child, name, snapshot, registryPath)) target.delete(name);
    else target.set(name, snapshot);
  }
}

/** Keep the values which an inherited file had before it read registry fallbacks. */
export function rememberRegistryFallbacks(
  result: Program,
  before: Program,
  registryPath: string,
  inherited?: RegistrySkillSnapshots
): void {
  const beforeBlock = skillsBlock(before);
  const after = properties(skillsBlock(result));
  const previous = properties(beforeBlock);
  const snapshots: RegistrySkillSnapshots = new Map();
  for (const [name, current] of Object.entries(after)) {
    if (!isRecord(current) || !Object.hasOwn(previous, name)) continue;
    const prior = previous[name]!;
    const registry = resolve(registryPath, '@skills', name, 'SKILL.md');
    const carried = inherited?.get(name);
    const file = fileOf(current);
    if (carried && file === carried.registry) {
      if (isRecord(prior) && isRecord(carried.resolved) && isRecord(carried.value)) {
        // Keep changes which this file made, and drop only what the registry gave.
        const value = new Map(Object.entries(prior));
        const changed = new Set<string>();
        const original = carried.value;
        const resolved = carried.resolved;
        for (const key of new Set([
          ...Object.keys(prior),
          ...Object.keys(resolved),
          ...Object.keys(original),
        ])) {
          if (same(prior[key], resolved[key])) {
            if (Object.hasOwn(original, key)) value.set(key, original[key]!);
            else value.delete(key);
          } else if (!key.startsWith('__')) {
            changed.add(key);
          }
        }
        // A text which another file added to the registry text still has that text in it
        if (
          changed.has('content') &&
          JSON.stringify(prior['content'] ?? null).includes(carried.registry)
        ) {
          continue;
        }
        const restored = Object.fromEntries(value);
        const entry =
          changed.size === 0 && carried.entry
            ? carried.entry
            : entryOf(restoreBlock(beforeBlock, new Map([[name, restored]])), name);
        snapshots.set(name, {
          value: restored,
          resolved: current,
          registry: carried.registry,
          ...(entry && { entry }),
        });
      }
    } else if (file === registry && fileOf(prior) !== registry) {
      const entry = entryOf(beforeBlock, name);
      snapshots.set(name, {
        value: prior,
        resolved: current,
        registry,
        ...(entry && { entry }),
      });
    }
  }
  if (snapshots.size > 0) saved.set(result, snapshots);
}

function restoreBlock(
  block: Block | undefined,
  restored: ReadonlyMap<string, Value>
): Block | undefined {
  if (!block) return undefined;
  const content = {
    ...block.content,
    properties: Object.fromEntries(
      Object.entries(properties(block)).map(([name, value]) => [
        name,
        restored.has(name) ? restored.get(name)! : value,
      ])
    ),
  } as Block['content'];
  return {
    ...block,
    content,
    ...(block.canonicalBody && {
      canonicalBody: reconcileBlockBody(block.canonicalBody, content),
    }),
  };
}

function takesImportedSkill(
  child: Program,
  name: string,
  snapshot: SavedSkill,
  registryPath: string
): boolean {
  const own = properties(skillsBlock(child));
  if (!Object.hasOwn(own, name)) return false;
  const file = fileOf(own[name]);
  if (!file || !file.endsWith('.md')) return false;
  return file !== snapshot.registry && dirname(file) !== resolve(registryPath, '@skills', name);
}

/**
 * Restore the inherited declaration for skills which the child imported earlier.
 * Registry skills are a fallback, and an imported skill file comes before them.
 */
export function parentForImportedSkills(
  parent: Program,
  child: Program,
  registryPath: string
): Program {
  const snapshots = saved.get(parent);
  const block = skillsBlock(parent);
  if (!snapshots || !block) return parent;
  const restored = new Map<string, Value>();
  for (const [name, snapshot] of snapshots) {
    if (takesImportedSkill(child, name, snapshot, registryPath)) {
      restored.set(name, snapshot.value);
    }
  }
  if (restored.size === 0) return parent;

  const updated = restoreBlock(block, restored)!;
  // Restore the original locations as well as the values.
  if (block.canonicalBody) {
    const entries = block.canonicalBody.entries.flatMap((entry) => {
      if (entry.type !== 'FieldEntry' || !restored.has(entry.name)) return [entry];
      const original = snapshots.get(entry.name)!.entry;
      return original ? [original] : [];
    });
    const replaced: Block = {
      ...updated,
      canonicalBody: reconcileBlockBody({ ...block.canonicalBody, entries }, updated.content),
    };
    return { ...parent, blocks: parent.blocks.map((b) => (b === block ? replaced : b)) };
  }
  return { ...parent, blocks: parent.blocks.map((b) => (b === block ? updated : b)) };
}
