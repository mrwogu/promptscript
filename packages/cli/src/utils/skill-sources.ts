import { readFileSync, realpathSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { ConsoleOutput } from '../output/console.js';
import { findGeneratedSkillCopies } from './generated-manifest.js';
import type { resolveUniversalDir } from './project-config.js';

/** What the resolver reports about the sources of skills in one run. */
export interface TrackedSkillSources {
  /** The SKILL.md each skill was read from, by skill name */
  from: Map<string, string>;
  /** Options for skill resolution */
  hooks: NonNullable<Parameters<typeof resolveUniversalDir>[1]>;
  /** Skill files that were read as sources */
  read: string[];
  /** Skills written in a `.prs` file that no SKILL.md supplies */
  inline(): Set<string>;
  /** Warn about each generated copy that was read because its source is gone */
  warnKept(outputRoot: string): void;
}

/**
 * Collect the skill sources of a run, and tell generated copies apart by the
 * manifest of the output directory.
 *
 * @param outputRoot - Output directory of the run
 */
export async function trackSkillSources(outputRoot: string): Promise<TrackedSkillSources> {
  const copies = await findGeneratedSkillCopies(outputRoot);
  const read: string[] = [];
  const inlineNames = new Set<string>();
  const kept = new Set<string>();
  const from = new Map<string, string>();
  return {
    from,
    hooks: {
      ...copies,
      onSkillSource: (path, name) => {
        if (copies.isCopyOfSource?.(path, readFileSync(path, 'utf-8'))) kept.add(path);
        read.push(path);
        from.set(name, path);
        inlineNames.delete(name);
      },
      // The project of the run resolves last, so the last report of a skill holds.
      onInlineSkill: (name) => {
        inlineNames.add(name);
        from.delete(name);
      },
    },
    read,
    inline: () => new Set(inlineNames),
    warnKept: (root) => {
      for (const path of kept) {
        const directory = relative(realpathSync(root), dirname(path)).replaceAll('\\', '/');
        ConsoleOutput.warning(
          `Kept ${path}: the file it was generated from is gone, so it is now the source of ` +
            `the skill. Delete ${directory} if you do not need it.`
        );
      }
    },
  };
}
