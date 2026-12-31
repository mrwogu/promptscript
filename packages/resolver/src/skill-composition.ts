import { basename } from 'node:path';
import {
  type Program,
  type Block,
  type BlockBody,
  type SkillsContent,
  type Value,
  type InlineUseDeclaration,
  type ProvenanceTrace,
  type SourceLocation,
  type ErrorCode,
  type ResolvedPhase,
  type SyntaxFeatureUsage,
  type TextContent,
  type TextPart,
  type SkillListPlaces,
  hasTargetLists,
  blocksWithInlineUses,
  bindParams,
  type FilledText,
  composedBody,
  getSkillPhaseSourceLabel,
  getSyntaxFeatureUsages,
  interpolateAST,
  composeSkill,
  composeSkills,
  phaseChanges,
  type SkillLayerEntry,
  phaseContextBlocks,
  rejectUnfilledTemplates,
  ResolveError,
  skillContentParts,
  skillListPlaces,
  skillPhaseFields,
  type ComposedPhase,
  type SkillPhaseFields,
  textList,
  skillReferenceFiles,
  wrapResolveError,
} from '@promptscript/core';
import { recordPhases } from './extended-content.js';
import { composedSkillName } from './skills.js';

// ── Configuration constants ────────────────────────────────────────

/** Maximum nesting depth for skill composition. */
const MAX_COMPOSITION_DEPTH = 3;

// ── Public types ───────────────────────────────────────────────────

/**
 * Options for skill composition resolution.
 */
export interface CompositionOptions {
  /** Resolve a sub-skill file through the full resolver pipeline. */
  resolveFile: (
    absPath: string,
    context?: CompositionResolutionContext
  ) => Promise<Program | ResolvedCompositionFile>;
  /** Resolve a path reference string to an absolute path. */
  resolvePath: (ref: string, fromFile: string) => string;
  /** Absolute path of the file being resolved (for cycle detection). */
  currentFile: string;
  /** Project root used to build portable `composed-from` markers. */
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

/**
 * Resolution state passed into nested composition loads.
 */
export interface CompositionResolutionContext {
  /** Files already being traversed by composition. */
  readonly resolutionStack: Set<string>;
  /** Current composition depth. */
  readonly depth: number;
}

/**
 * Result returned by a resolver that can provide child provenance.
 */
export interface ResolvedCompositionFile {
  /** Resolved child AST. */
  readonly ast: Program;
  /** Provenance collected while resolving the child. */
  readonly provenance?: ProvenanceTrace;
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

  const composed = composeSkills(skillsBlock, content, options.skillNames, (skill, place) => {
    const added = composeSkill({}, phases, options.currentFile, place);
    return recordPhases(skill, composeSkill(skill, phases, options.currentFile, place), {
      content: added['content'] as TextContent,
      references: textList(added['references']),
      tools: textList(added['allowedTools']),
    });
  });
  return {
    content: composed,
    canonicalBody: composedBody(skillsBlock, composed, phases, options.skillNames),
    syntaxFeatures: phases.flatMap((phase) => phase.syntaxFeatures),
  };
}

/**
 * Bind the params of an inline @use to the sub-skill and interpolate them.
 * Defaults apply even when the @use passes no args.
 */
function bindSubSkillParams(
  subAst: Program,
  inlineUse: InlineUseDeclaration,
  absPath: string,
  filled: FilledText | undefined
): Program {
  if (!subAst.meta?.params && !inlineUse.params?.length) {
    return subAst;
  }
  try {
    const params = bindParams(inlineUse.params, subAst.meta?.params, absPath, inlineUse.loc);
    const ctx = {
      params,
      sourceFile: absPath,
      args: inlineUse.params,
      trustFileValues: true,
      filled,
    };
    return params.size > 0 ? interpolateAST(subAst, ctx) : subAst;
  } catch (err) {
    throw wrapResolveError(
      err,
      `Failed to bind params for sub-skill '${inlineUse.path.raw}': ${err instanceof Error ? err.message : String(err)}`,
      inlineUse.loc
    );
  }
}

/**
 * Reject a `{{template}}` in an argument which goes into the text that the composition takes
 * from a SKILL.md.
 */
function rejectUnfilledArguments(ast: Program, absPath: string): void {
  const skills = ast.blocks.find((block) => block.name === 'skills')?.content;
  if (!skills || !('properties' in skills)) return;
  const name = composedSkillName(Object.keys(skills.properties), absPath);
  const skill = skills.properties[name ?? ''];
  if (!isSkillObject(skill)) return;
  const obj = skill as Record<string, Value>;
  const params = obj['params'] as Record<string, Value> | undefined;
  rejectUnfilledTemplates(
    textList(obj['__templateArgs']).map((param) => params?.[param] ?? obj[param])
  );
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
    const { message, code, cause } = wrapResolveError(
      err,
      `Failed to resolve sub-skill path '${inlineUse.path.raw}': ${err instanceof Error ? err.message : String(err)}`
    );
    // `resolvePath` gets only the text of the path, so the place in its error is made up
    throw new ResolveError(message, inlineUse.loc, code as ErrorCode, cause);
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
  const childContext: CompositionResolutionContext = {
    resolutionStack: childStack,
    depth: depth + 1,
  };

  let subAst: Program;
  let childProvenance: ProvenanceTrace | undefined;
  try {
    const resolvedFile = await options.resolveFile(absPath, childContext);
    if (isResolvedCompositionFile(resolvedFile)) {
      subAst = resolvedFile.ast;
      childProvenance = resolvedFile.provenance;
    } else {
      subAst = resolvedFile;
    }
  } catch (err) {
    throw wrapResolveError(
      err,
      `Failed to resolve sub-skill '${inlineUse.path.raw}': ${err instanceof Error ? err.message : String(err)}`,
      inlineUse.loc
    );
  }

  subAst = bindSubSkillParams(subAst, inlineUse, absPath, options.filled);
  rejectUnfilledArguments(subAst, absPath);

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
    ...(skillDef.definitionLoc ? { definitionLoc: skillDef.definitionLoc } : {}),
    alias: inlineUse.alias,
    description: skillDef.description,
    skillContent: skillDef.content,
    skillParts: skillDef.skillParts ?? [],
    ...(skillDef.listPlaces ? { listPlaces: skillDef.listPlaces } : {}),
    allowedTools: skillDef.allowedTools,
    references: skillDef.references,
    ...(skillDef.referenceFiles ? { referenceFiles: skillDef.referenceFiles } : {}),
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
    ...(childProvenance ? { provenance: childProvenance } : {}),
  };
}

function isResolvedCompositionFile(
  value: Program | ResolvedCompositionFile
): value is ResolvedCompositionFile {
  return (
    typeof value === 'object' &&
    value !== null &&
    'ast' in value &&
    typeof value.ast === 'object' &&
    value.ast !== null &&
    value.ast.type === 'Program'
  );
}

/**
 * Extracted skill definition from a sub-skill file.
 */
interface ExtractedSkillDef {
  name: string;
  definitionLoc?: SourceLocation;
  description?: string;
  content?: string;
  skillParts?: readonly TextPart[];
  listPlaces?: SkillListPlaces;
  allowedTools: string[];
  references: string[];
  referenceFiles?: ReadonlyMap<string, string[]>;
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

  const matchName = composedSkillName(skillNames, absPath);
  if (!matchName) {
    return {
      name: fileBaseName,
      allowedTools: [],
      references: [],
      requires: [],
    };
  }

  const skillObj = props[matchName];
  const definitionLoc = skillsBlock.canonicalBody
    ? [...skillsBlock.canonicalBody.entries]
        .reverse()
        .find((entry) => entry.type === 'FieldEntry' && entry.name === matchName)?.loc
    : skillsBlock.loc;
  if (!isSkillObject(skillObj)) {
    return {
      name: matchName,
      definitionLoc,
      allowedTools: [],
      references: [],
      requires: [],
    };
  }

  const obj = skillObj as Record<string, Value>;

  return {
    name: matchName,
    definitionLoc,
    ...skillPhaseFields(obj),
    changes: phaseChanges(obj),
    referenceFiles: skillReferenceFiles(obj, skillsBlock.loc.file),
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
