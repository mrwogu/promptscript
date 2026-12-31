/**
 * Browser-compatible skill composition resolver.
 *
 * Mirrors `@promptscript/resolver/skill-composition` so the browser compiler
 * processes inline `@use` declarations inside `@skills` blocks, matching CLI
 * output. Uses a local `basename` helper instead of Node's `path` module.
 */

import type {
  Program,
  Block,
  BlockBody,
  SkillsContent,
  Value,
  InlineUseDeclaration,
  ResolvedPhase,
  SyntaxFeatureUsage,
  TextPart,
  SkillListPlaces,
} from '@promptscript/core';
import {
  hasTargetLists,
  getSkillPhaseSourceLabel,
  getSyntaxFeatureUsages,
  composedBody,
  composeSkill,
  composeSkills,
  phaseChanges,
  type SkillLayerEntry,
  phaseContextBlocks,
  ResolveError,
  skillContentParts,
  skillListPlaces,
  skillPhaseFields,
  type ComposedPhase,
  type SkillPhaseFields,
  blocksWithInlineUses,
  bindParams,
  type FilledText,
  interpolateAST,
  type TemplateContext,
  wrapResolveError,
} from '@promptscript/core';

// ── Configuration constants ────────────────────────────────────────

/** Maximum nesting depth for skill composition. */
const MAX_COMPOSITION_DEPTH = 3;

// ── Public types ───────────────────────────────────────────────────

/**
 * Options for skill composition resolution.
 */
export interface CompositionOptions {
  /** Resolve the sub-skill file of an inline @use through the full resolver pipeline. */
  resolveFile: (absPath: string, use: InlineUseDeclaration) => Promise<Program>;
  /** Resolve a path reference string to an absolute path. */
  resolvePath: (ref: string, fromFile: string) => string;
  /** Absolute path of the file being resolved (for cycle detection). */
  currentFile: string;
  /** Virtual project root used to build portable `composed-from` markers. */
  projectRoot?: string;
  /** Accumulated resolution stack for cycle detection. */
  resolutionStack?: Set<string>;
  /** Current nesting depth (0-based). */
  depth?: number;
  /** Whether the composing file has a syntax version with `onlyFor`. */
  hasTargetLists?: boolean;
  /** The skills which get the phases. Every skill of the block when it is not set. */
  skillNames?: ReadonlySet<string>;
  /** Counts what parameters fill, for the whole resolution. */
  filled?: FilledText;
}

// ── Local helpers ──────────────────────────────────────────────────

/**
 * Browser-compatible basename: returns the last segment of a path.
 * Splits on both `/` and `\` so Windows-style paths work too.
 * Replaces Node's `path.basename` which is not available in the browser.
 */
function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter((s) => s.length > 0);
  return parts[parts.length - 1] ?? path;
}

// ── Main entry point ───────────────────────────────────────────────

/**
 * Resolve inline `@use` declarations inside `@skills` blocks.
 *
 * For each inline `@use`, the referenced sub-skill is loaded through the
 * full resolver pipeline, its skill definition and context blocks are
 * extracted, and the result is flattened into the parent skill as a
 * numbered phase section.
 *
 * @param ast - Program AST that may contain @skills blocks with inlineUses
 * @param options - Composition resolution options
 * @returns Updated AST with inline uses resolved and consumed
 */
export async function resolveSkillComposition(
  ast: Program,
  options: CompositionOptions
): Promise<Program> {
  const depth = options.depth ?? 0;
  const resolutionStack = options.resolutionStack ?? new Set<string>();

  // Quick scan: any @skills blocks with inlineUses?
  const skillsBlocks = blocksWithInlineUses(ast.blocks);

  if (skillsBlocks.length === 0) {
    return ast;
  }

  // Process each skills block
  const updatedBlocks = [...ast.blocks];
  const syntaxFeatures = [...(ast.syntaxFeatures ?? [])];

  for (const skillsBlock of skillsBlocks) {
    const idx = updatedBlocks.indexOf(skillsBlock);
    if (idx === -1) continue;

    const content = skillsBlock.content;
    const inlineUses = content.inlineUses!;

    // Find the skill entry that owns these inline uses.
    // Inline uses are at the skills block level, so we need to find which
    // skill definition they belong to. Convention: they belong to the skill
    // whose ObjectContent contains the inlineUses.
    // We process per-skill: iterate skill properties and find which ones
    // have ObjectContent with inlineUses attached.
    const resolvedComposition = await resolveSkillsBlockComposition(
      skillsBlock,
      content,
      inlineUses,
      { ...options, hasTargetLists: hasTargetLists(ast) },
      depth,
      resolutionStack
    );

    updatedBlocks[idx] = {
      ...skillsBlock,
      content: resolvedComposition.content,
      canonicalBody: resolvedComposition.canonicalBody,
    };
    syntaxFeatures.push(...resolvedComposition.syntaxFeatures);
  }

  return {
    ...ast,
    blocks: updatedBlocks,
    syntaxFeatures,
  };
}

// ── Internal helpers ───────────────────────────────────────────────

/**
 * Process all inline @use declarations in a @skills block, with or without a free text.
 */
async function resolveSkillsBlockComposition(
  skillsBlock: Block,
  content: SkillsContent,
  inlineUses: InlineUseDeclaration[],
  options: CompositionOptions,
  depth: number,
  resolutionStack: Set<string>
): Promise<{
  content: SkillsContent;
  canonicalBody: BlockBody;
  syntaxFeatures: SyntaxFeatureUsage[];
}> {
  // Collect resolved phases
  const phases: ResolvedPhase[] = [];

  for (let i = 0; i < inlineUses.length; i++) {
    const inlineUse = inlineUses[i]!;
    phases.push(await resolveInlineUse(inlineUse, i + 1, options, depth, resolutionStack));
  }

  const composed = composeSkills(skillsBlock, content, options.skillNames, (skill, place) =>
    composeSkill(skill, phases, options.currentFile, place)
  );
  return {
    content: composed,
    canonicalBody: composedBody(skillsBlock, composed, phases, options.skillNames),
    syntaxFeatures: phases.flatMap((phase) => phase.syntaxFeatures),
  };
}

/**
 * Resolve a single inline @use declaration to a phase.
 */
async function resolveInlineUse(
  inlineUse: InlineUseDeclaration,
  phaseNumber: number,
  options: CompositionOptions,
  depth: number,
  resolutionStack: Set<string>
): Promise<ResolvedPhase> {
  // Depth check
  if (depth >= MAX_COMPOSITION_DEPTH) {
    throw new ResolveError(
      `Skill composition depth limit exceeded (max ${MAX_COMPOSITION_DEPTH}): ` +
        `${inlineUse.path.raw} from ${options.currentFile}`,
      inlineUse.loc
    );
  }

  // Resolve the path
  let absPath: string;
  try {
    absPath = options.resolvePath(inlineUse.path.raw, options.currentFile);
  } catch (err) {
    throw wrapResolveError(
      err,
      `Failed to resolve sub-skill path '${inlineUse.path.raw}': ${err instanceof Error ? err.message : String(err)}`,
      inlineUse.loc
    );
  }

  // Cycle detection
  if (resolutionStack.has(absPath)) {
    throw new ResolveError(
      `Circular skill composition detected: ${inlineUse.path.raw} (${absPath}) ` +
        `is already in the resolution stack`,
      inlineUse.loc
    );
  }

  // Resolve the sub-skill through the full pipeline
  const childStack = new Set(resolutionStack);
  childStack.add(options.currentFile);

  let subAst: Program;
  try {
    subAst = await options.resolveFile(absPath, inlineUse);
  } catch (err) {
    throw wrapResolveError(
      err,
      `Failed to resolve sub-skill '${inlineUse.path.raw}': ${err instanceof Error ? err.message : String(err)}`,
      inlineUse.loc
    );
  }

  if (subAst.meta?.params || inlineUse.params?.length) {
    try {
      const boundParams = bindParams(inlineUse.params, subAst.meta?.params, absPath, inlineUse.loc);
      if (boundParams.size > 0) {
        const ctx: TemplateContext = {
          params: boundParams,
          sourceFile: absPath,
          args: inlineUse.params,
          filled: options.filled,
        };
        subAst = interpolateAST(subAst, ctx);
      }
    } catch (err) {
      throw wrapResolveError(
        err,
        `Failed to bind params for sub-skill '${inlineUse.path.raw}': ${err instanceof Error ? err.message : String(err)}`,
        inlineUse.loc
      );
    }
  }

  // Extract skill definition from the sub-skill's @skills block
  const skillDef = extractSkillDefinition(subAst, absPath);

  // Extract context blocks
  const contextBlocks = phaseContextBlocks(subAst);

  // Determine phase name
  const phaseName = inlineUse.alias ?? skillDef.name;

  return {
    phaseNumber,
    name: phaseName,
    source: absPath,
    label: getSkillPhaseSourceLabel(absPath, options.projectRoot),
    loc: inlineUse.loc,
    alias: inlineUse.alias,
    description: skillDef.description,
    skillContent: skillDef.content,
    skillParts: skillDef.skillParts ?? [],
    ...(skillDef.listPlaces ? { listPlaces: skillDef.listPlaces } : {}),
    allowedTools: skillDef.allowedTools,
    references: skillDef.references,
    requires: skillDef.requires,
    equalDefinitions: skillDef.equalDefinitions,
    changes: skillDef.changes,
    inputs: skillDef.inputs,
    outputs: skillDef.outputs,
    onlyFor: skillDef.onlyFor,
    phases: skillDef.phases,
    // A SKILL.md has no syntax version, so there the composing file decides
    hasTargetLists: options.hasTargetLists || (subAst.meta !== undefined && hasTargetLists(subAst)),
    contextBlocks,
    syntaxFeatures: getSyntaxFeatureUsages(subAst),
  };
}

/**
 * Extracted skill definition from a sub-skill file.
 */
interface ExtractedSkillDef {
  name: string;
  description?: string;
  content?: string;
  skillParts?: readonly TextPart[];
  listPlaces?: SkillListPlaces;
  allowedTools: string[];
  references: string[];
  requires: string[];
  equalDefinitions?: NonNullable<SkillPhaseFields['equalDefinitions']>;
  changes?: SkillLayerEntry[];
  inputs?: Record<string, Value>;
  outputs?: Record<string, Value>;
  onlyFor?: string[];
  phases?: ComposedPhase[];
}

/**
 * Extract the skill definition from a resolved sub-skill AST.
 *
 * Looks for the @skills block and extracts the first (or filename-matching)
 * skill definition.
 */
function extractSkillDefinition(ast: Program, absPath: string): ExtractedSkillDef {
  const skillsBlock = ast.blocks.find((b) => b.name === 'skills');

  // Default name from filename
  const fileBaseName = basename(absPath)
    .replace(/\.prs$/, '')
    .replace(/\.md$/, '');

  if (!skillsBlock || !('properties' in skillsBlock.content)) {
    return {
      name: fileBaseName,
      allowedTools: [],
      references: [],
      requires: [],
    };
  }

  const props = skillsBlock.content.properties;
  const skillNames = Object.keys(props);

  // Try to match by filename first, then use first entry
  const matchName = skillNames.find((n) => n === fileBaseName) ?? skillNames[0];
  if (!matchName) {
    return {
      name: fileBaseName,
      allowedTools: [],
      references: [],
      requires: [],
    };
  }

  const skillObj = props[matchName];
  if (!isSkillObject(skillObj)) {
    return {
      name: matchName,
      allowedTools: [],
      references: [],
      requires: [],
    };
  }

  const obj = skillObj as Record<string, Value>;

  return {
    name: matchName,
    ...skillPhaseFields(obj),
    changes: phaseChanges(obj),
    skillParts: skillContentParts(obj, matchName, skillsBlock),
    listPlaces: skillListPlaces(matchName, skillsBlock),
  };
}

// ── Utility helpers ────────────────────────────────────────────────

/**
 * Type guard: check if a value looks like a skill object (non-null, non-array object).
 */
function isSkillObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
