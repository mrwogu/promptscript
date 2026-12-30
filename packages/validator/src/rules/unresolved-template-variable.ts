import {
  compareVersions,
  getMinimumVersionForFeature,
  isPathTokenName,
  SYNTAX_FEATURES,
  TEMPLATE_VARIABLE_PATTERN,
  TEXT_PARTS,
  textPartSpans,
  type Block,
  type BlockContent,
  type Program,
  type SourceLocation,
  type Value,
  isParserNode,
} from '@promptscript/core';
import type { RuleContext, ValidationRule } from '../types.js';
import { offsetLocation, walkText } from '../walker.js';
import { getPromptExtraction } from './prompt-rule-utils.js';
import { isValidSemver } from './valid-semver.js';

const FENCE = /^\s*(```|~~~)/;
const PROMPT_TEXT_KEYS = new Set(['system', 'user']);

const INLINE_CODE = /`[^`\n]*`/g;

/** Blank out fenced code blocks and inline code spans, keeping offsets and line breaks. */
function maskFencedCode(text: string): string {
  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      const isFence = FENCE.test(line);
      const masked = inFence || isFence;
      if (isFence) inFence = !inFence;
      return masked
        ? ' '.repeat(line.length)
        : line.replace(INLINE_CODE, (code) => ' '.repeat(code.length));
    })
    .join('\n');
}

function isPlainObject(value: Value): value is Record<string, Value> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !isParserNode(value)
  );
}

/** The program without the `system` and `user` text of `@prompts` entries. */
function withoutPromptText(ast: Program): Program {
  const strip = (block: Block): Block => {
    const content: BlockContent = block.content;
    if (block.name !== 'prompts') return block;
    if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return block;
    const properties: Record<string, Value> = {};
    for (const [key, entry] of Object.entries(content.properties)) {
      properties[key] = isPlainObject(entry)
        ? Object.fromEntries(Object.entries(entry).filter(([name]) => !PROMPT_TEXT_KEYS.has(name)))
        : entry;
    }
    return { ...block, content: { ...content, properties } };
  };
  return { ...ast, blocks: ast.blocks.map(strip) };
}

/** Skill keys which SKILL.md frontmatter can give, parsed next to the raw text of it. */
const FRONTMATTER_COPIES: ReadonlySet<string> = new Set([
  'description',
  'params',
  'inputs',
  'outputs',
  'references',
  'scripts',
  'compatibility',
  'metadata',
  'allowedTools',
  'license',
]);

/** A private copy, so a stray exec or test on the shared export cannot move our lastIndex. */
function templatePattern(): RegExp {
  return new RegExp(TEMPLATE_VARIABLE_PATTERN.source, TEMPLATE_VARIABLE_PATTERN.flags);
}

/** The `{{name}}` which a text leaves to be printed. */
function placeholders(text: string): RegExpExecArray[] {
  const masked = maskFencedCode(text);
  // Target path tokens like {{prs.dotDir}} are replaced by every formatter.
  return [...masked.matchAll(templatePattern())].filter(
    (match) => masked[match.index - 1] !== '\\' && !isPathTokenName(match[1]!)
  );
}

/** The file which a text was written in, when its place is known. */
function writtenIn(loc: SourceLocation): string | undefined {
  return loc[TEXT_PARTS]?.[0]?.loc.file;
}

/** The values of one skill which SKILL.md frontmatter can give, and the raw text of it. */
function frontmatterValuesOnly(skill: Record<string, Value>): Record<string, Value> {
  return Object.fromEntries(
    Object.entries(skill).filter(
      ([key]) => key === '__rawFrontmatter' || FRONTMATTER_COPIES.has(key)
    )
  );
}

/** The places of the parsed values of one skill which its raw frontmatter holds too. */
function copiesOfSkill(
  ast: Program,
  raw: string
): { places: SourceLocation[]; reported: ReadonlySet<string> } {
  let file: string | undefined;
  let rawLoc: SourceLocation | undefined;
  const parsed: SourceLocation[] = [];
  walkText(ast, (text, loc) => {
    if (text === raw) {
      file = writtenIn(loc);
      rawLoc = loc;
    } else parsed.push(loc);
  });
  // A variable which only another file wrote into the merged text silences nothing here
  const spans = [...textPartSpans(rawLoc?.[TEXT_PARTS] ?? [], raw)];
  const reported = new Set(
    placeholders(raw)
      .filter((m) =>
        spans.some((s) => s.part.loc.file === file && m.index >= s.start && m.index < s.end)
      )
      .map((m) => m[0])
  );
  // A value written in another file, such as a .prs one, is no copy. Neither is one
  // without a place of its own, which shares its location with other texts.
  return {
    places: parsed.filter((loc) => file !== undefined && writtenIn(loc) === file),
    reported,
  };
}

/**
 * The parsed values of each skill which its raw frontmatter holds too, each with the
 * placeholders which the frontmatter is reported for. The frontmatter is what gets printed,
 * so those are not reported a second time.
 */
function frontmatterCopies(ast: Program): Map<SourceLocation, ReadonlySet<string>> {
  const copies = new Map<SourceLocation, ReadonlySet<string>>();
  for (const block of ast.blocks.filter((b) => b.name === 'skills')) {
    const content = block.content;
    if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') continue;
    for (const [name, skill] of Object.entries(content.properties)) {
      if (!isPlainObject(skill)) continue;
      const raw = skill['__rawFrontmatter'];
      if (typeof raw !== 'string') continue;

      const properties = { [name]: frontmatterValuesOnly(skill) };
      const alone = { ...block, content: { ...content, properties, listItems: [] } };
      const program = { ...ast, blocks: [alone], extends: [], overrides: [] };
      const { places, reported } = copiesOfSkill(program, raw);
      for (const loc of places) copies.set(loc, reported);
    }
  }
  return copies;
}

function scan(ctx: RuleContext, program: Program, skipDotted: boolean): void {
  const copies = frontmatterCopies(program);
  walkText(program, (text, loc, inDefault) => {
    // A default is not printed, so a variable in it is not printed either.
    if (inDefault) return;
    for (const match of placeholders(text)) {
      if (copies.get(loc)?.has(match[0])) continue;
      const name = match[1]!;
      const dotted = name.includes('.');
      if (dotted && skipDotted) continue;
      ctx.report({
        message: dotted
          ? `{{${name}}} is not a template variable outside prompt text and is printed literally`
          : `{{${name}}} is not bound and is printed literally`,
        location: offsetLocation(loc, text, match.index),
        suggestion: dotted
          ? 'Remove it, or move it into the system or user text of a @prompts entry, where {{input.<name>}} is a runtime slot.'
          : 'Bind it with a parameter or remove it.',
      });
    }
  });
}

/**
 * PS045: Unresolved template variables.
 *
 * From syntax 1.6.0, a `{{name}}` that is still in the resolved text was never
 * bound, and a dotted `{{a.b}}` outside the `system` and `user` text of a
 * prompt is not a runtime slot. Both are printed literally by every target.
 * Fenced code blocks, inline code spans, escaped `\{{` and the `= value` default of a field are
 * skipped. Prompt text is checked by PS043.
 */
export const unresolvedTemplateVariable: ValidationRule = {
  id: 'PS045',
  name: 'unresolved-template-variable',
  description: 'Template variables left in resolved text are printed literally',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    const syntax = ctx.ast.meta?.fields['syntax'];
    const minimum = getMinimumVersionForFeature(SYNTAX_FEATURES.PROMPT_DEFINITIONS);
    if (
      typeof syntax !== 'string' ||
      !isValidSemver(syntax) ||
      minimum === undefined ||
      compareVersions(syntax, minimum) < 0
    ) {
      return;
    }

    const composed = new Set<string>(
      getPromptExtraction(ctx).prompts.flatMap((prompt) => prompt.compose)
    );
    const program = withoutPromptText(ctx.ast);
    // PS043 owns dotted names in composed blocks, so only plain names are checked there.
    const isComposed = (block: Block): boolean => composed.has(block.name);
    scan(ctx, { ...program, blocks: program.blocks.filter((b) => !isComposed(b)) }, false);
    scan(
      ctx,
      { ...program, blocks: program.blocks.filter(isComposed), extends: [], overrides: [] },
      true
    );
  },
};
