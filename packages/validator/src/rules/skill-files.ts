import type { Program, SourceLocation } from '@promptscript/core';
import { isRuleExcludedForLocation } from '../import-exclusions.js';
import type { RuleContext, Severity, ValidationRule } from '../types.js';
import { skillObjects } from './skill-fields.js';

/** A text file of a skill next to its `SKILL.md` */
export interface SkillFile {
  /** An agent reads a reference as text. Everything else is a script or data. */
  kind: 'reference' | 'other';
  /** How a message names the file */
  name: string;
  text: string;
  /** The start of the file, or the place of the block when the file is not known */
  loc: SourceLocation;
  /** Whether `loc` is in the file itself */
  isPlaced: boolean;
  /** Other files with the same text, which the skill lists for the same path */
  equalFiles: string[];
}

/** What a rule finds in a text */
export interface TextFinding {
  message: string;
  index: number;
  suggestion: string;
}

/** Whether an agent reads a file of a skill as text. Some targets print it too. Code is not one. */
function isReferenceFile(path: string): boolean {
  return `/${path}`.includes('/references/') || /\.(?:md|mdx|txt)$/i.test(path);
}

function startOf(file: string): SourceLocation {
  return { file, line: 1, column: 1, offset: 0 };
}

/**
 * The text files of all skills with their place. A file of two skills is there once, with the
 * equal files of both.
 */
function skillFiles(ast: Program): SkillFile[] {
  const seen = new Map<string, SkillFile>();
  return skillObjects(ast).flatMap(({ skillName, skill, loc }) => {
    const resources: unknown[] = Array.isArray(skill['resources']) ? skill['resources'] : [];
    return resources.flatMap((resource): SkillFile[] => {
      const { relativePath, content, origin, equalOrigins } = (resource ?? {}) as Record<
        string,
        unknown
      >;
      if (typeof relativePath !== 'string' || typeof content !== 'string') return [];
      // On Windows the resolver gives a path with backslashes
      const path = relativePath.replaceAll('\\', '/');
      const kind = isReferenceFile(path) ? 'reference' : 'other';
      const name = `"${path}" of the skill "${skillName}"`;
      if (typeof origin !== 'string')
        return [{ kind, name, text: content, loc, isPlaced: false, equalFiles: [] }];
      const equalFiles = Array.isArray(equalOrigins) ? (equalOrigins as string[]) : [];
      // The same file can be a reference of one skill and no reference of another one
      const key = [kind, origin, content].join('\n');
      const known = seen.get(key);
      if (known) {
        known.equalFiles = [...new Set([...known.equalFiles, ...equalFiles])];
        return [];
      }
      const start = startOf(origin);
      const file: SkillFile = { kind, name, text: content, loc: start, isPlaced: true, equalFiles };
      seen.set(key, file);
      return [file];
    });
  });
}

/**
 * The skill files which a rule has to read: those which no exclude of the project covers. When an
 * exclude covers only one of two equal files, the place is in the other one.
 */
export function scannedSkillFiles(
  ctx: RuleContext,
  rule: ValidationRule,
  excludes = ctx.config.forcedRules?.excludes ?? ctx.config.excludes
): SkillFile[] {
  const config = { ...ctx.config, excludes };
  // Two entries with different files can end up in the same equal file
  const selected = new Set<string>();
  return skillFiles(ctx.ast).flatMap((file) => {
    const loc = [file.loc, ...file.equalFiles.map(startOf)].find(
      (place) => !isRuleExcludedForLocation(rule, place, config)
    );
    if (!loc) return [];
    if (file.isPlaced) {
      const key = [file.kind, loc.file, file.text].join('\n');
      if (selected.has(key)) return [];
      selected.add(key);
    }
    return [{ ...file, loc }];
  });
}

/** The places of findings, in the order of the text. The text is read once for all of them. */
function placed(
  { text, loc, isPlaced }: SkillFile,
  findings: readonly TextFinding[]
): { finding: TextFinding; line: number; location: SourceLocation }[] {
  let line = 1;
  let lineStart = 0;
  let lineEnd = text.indexOf('\n');
  return [...findings]
    .sort((a, b) => a.index - b.index)
    .map((finding) => {
      while (lineEnd !== -1 && lineEnd < finding.index) {
        line++;
        lineStart = lineEnd + 1;
        lineEnd = text.indexOf('\n', lineStart);
      }
      const column = finding.index - lineStart + 1;
      const location = isPlaced ? { ...loc, line, column, offset: finding.index } : loc;
      return { finding, line, location };
    });
}

/**
 * Report what a rule found in a skill file.
 *
 * The author of the project often cannot edit the file of an imported skill, so the message
 * says how to allow the text.
 */
export function reportInFile(
  ctx: RuleContext,
  file: SkillFile,
  findings: readonly TextFinding[],
  severity?: Severity
): void {
  for (const { finding, line, location } of placed(file, findings)) {
    ctx.report({
      message: `Line ${line} of ${file.name}: ${finding.message}`,
      location,
      suggestion: `${finding.suggestion.replace(/\.$/, '')}. For an imported skill you can allow it with validation.excludes`,
      ...(severity && { severity }),
    });
  }
}

/**
 * Print what is only a guess in a skill file, as one warning for the file. It goes to the logger
 * like the warnings of the resolver, so `--strict` does not fail because of it. A project which
 * sets the rule to `error` gets errors. A release does this too, but not for a guess.
 */
export function printInFile(
  ctx: RuleContext,
  rule: ValidationRule,
  file: SkillFile,
  findings: readonly TextFinding[]
): void {
  const isForced = ctx.config.forcedRules?.names.includes(rule.name) ?? false;
  if (ctx.config.rules?.[rule.name] === 'error' && !isForced) {
    reportInFile(ctx, file, findings);
    return;
  }
  const [first] = placed(file, findings);
  if (!first) return;
  const more = findings.length > 1 ? ` (and ${findings.length - 1} more in this file)` : '';
  ctx.config.logger?.warn(
    `${rule.id}: Line ${first.line} of ${file.name}: ${first.finding.message}${more}`
  );
}

/** The severity of a finding which is a warning in a skill file, when the project sets no other. */
export function warningUnlessSet(ctx: RuleContext, rule: ValidationRule): Severity | undefined {
  return ctx.config.rules?.[rule.name] ? undefined : 'warning';
}
