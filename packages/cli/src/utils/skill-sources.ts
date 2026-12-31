import { readFileSync, realpathSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { ConsoleOutput } from '../output/console.js';
import { findGeneratedSkillCopies, type GeneratedSkillCopies } from './generated-manifest.js';
import type { resolveUniversalDir } from './project-config.js';

/** What the resolver reports about the sources of skills in one run. */
export interface TrackedSkillSources {
  /** The SKILL.md each skill was read from, by skill name */
  from: Map<string, string>;
  /** Options for skill resolution */
  hooks: NonNullable<Parameters<typeof resolveUniversalDir>[1]>;
  /** The part of the hooks which only tells {@link files}, for a project without a universal directory */
  fileHooks: Pick<TrackedSkillSources['hooks'], 'onSkillSource' | 'onSkillResources'>;
  /** Skill files that were read as sources */
  read: string[];
  /**
   * All files which skills were read from, by absolute path, with the places which they have in
   * the skills, for example `commit/SKILL.md` or `commit/references/a.md`
   */
  files(): Map<string, Set<string>>;
  /** SKILL.md files which an `@extend` appends a text to */
  appended(): string[];
  /** Skills written in a `.prs` file that no SKILL.md supplies */
  inline(): Set<string>;
  /** Warn about each generated copy that was read because its source is gone */
  warnKept(): void;
}

function addPlace(files: Map<string, Set<string>>, path: string, place: string): void {
  files.set(path, new Set([...(files.get(path) ?? []), place]));
}

/**
 * Collect the skill sources of a run, and tell generated copies apart by the
 * manifests. A build with its own output directory also reads the universal
 * directory of the project, which the manifest of the project lists.
 *
 * @param outputRoot - Output directory of the run
 * @param projectRoot - Directory that holds the universal directory
 */
export async function trackSkillSources(
  outputRoot: string,
  projectRoot: string = outputRoot
): Promise<TrackedSkillSources> {
  const roots = [...new Set([resolve(outputRoot), resolve(projectRoot)])];
  const found = await Promise.all(roots.map((root) => findGeneratedSkillCopies(root)));
  const either = (
    name: keyof GeneratedSkillCopies
  ): GeneratedSkillCopies[typeof name] | undefined => {
    const tests = found.map((copies) => copies[name]).filter((test) => test !== undefined);
    if (tests.length === 0) return undefined;
    return (path, content) => tests.some((test) => test(path, content));
  };
  const isGeneratedCopy = either('isGeneratedCopy');
  const isCopyOfSource = either('isCopyOfSource');
  const copies = {
    ...(isGeneratedCopy ? { isGeneratedCopy } : {}),
    ...(isCopyOfSource ? { isCopyOfSource } : {}),
  };
  const read: string[] = [];
  const inlineNames = new Set<string>();
  const kept = new Map<string, string>();
  const from = new Map<string, string>();
  const appended = new Map<string, string>();
  const skillFiles = new Map<string, Set<string>>();
  const resources = new Map<string, [origin: string, place: string][]>();
  const fileHooks: TrackedSkillSources['fileHooks'] = {
    onSkillSource: (path, name) => addPlace(skillFiles, path, `${name}/SKILL.md`),
    onSkillResources: (name, files) => {
      resources.set(
        name,
        files.flatMap(({ origin, relativePath }): [string, string][] =>
          origin === undefined ? [] : [[origin, `${name}/${relativePath}`]]
        )
      );
    },
  };
  return {
    from,
    fileHooks,
    hooks: {
      ...copies,
      ...fileHooks,
      onSkillSource: (path, name, takesAppendedText) => {
        if (takesAppendedText) appended.set(name, path);
        else appended.delete(name);
        if (copies.isCopyOfSource?.(path, readFileSync(path, 'utf-8'))) kept.set(name, path);
        else kept.delete(name);
        read.push(path);
        fileHooks.onSkillSource?.(path, name);
        from.set(name, path);
        inlineNames.delete(name);
      },
      // The project of the run resolves last, so the last report of a skill holds.
      onInlineSkill: (name) => {
        inlineNames.add(name);
        from.delete(name);
        kept.delete(name);
        appended.delete(name);
      },
    },
    read,
    files: () => {
      const all = new Map([...skillFiles].map(([path, places]) => [path, new Set(places)]));
      for (const [origin, place] of [...resources.values()].flat()) addPlace(all, origin, place);
      return all;
    },
    appended: () => [...appended.values()],
    inline: () => new Set(inlineNames),
    // The project root exists also when the output directory does not yet.
    warnKept: () => {
      for (const path of kept.values()) {
        const directory = relative(realpathSync(projectRoot), dirname(path)).replaceAll('\\', '/');
        ConsoleOutput.warning(
          `Kept ${path}: the file it was generated from is gone, so it is now the source of ` +
            `the skill. Delete ${directory} if you do not need it.`
        );
      }
    },
  };
}
