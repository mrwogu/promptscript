import { CstNode, IToken } from 'chevrotain';
import { parser } from './parser.js';
import { MAY_HAVE_LOGIN } from './error-messages.js';
import type {
  ArrayElementNode,
  ArrayValueNode,
  BlockBody,
  BlockEntry,
  CanonicalBlock,
  CanonicalExtendBlock,
  CanonicalOverrideBlock,
  CanonicalProgram,
  FieldEntry,
  PresentationEntry,
  OverrideReplacement,
  ProgramOperation,
  MetaBlock,
  InheritDeclaration,
  UseDeclaration,
  InlineUseDeclaration,
  ReplaceModifier,
  PathReference,
  Value,
  TextContent,
  TypeExpression,
  SourceLocation,
  SyntaxFeatureUsage,
  ParamArgument,
  ParamDefinition,
  ParamType,
  TemplateExpression,
  ValueNode,
} from '@promptscript/core';
import { longFenceLength } from '../lexer/text-block.js';
import { readTextBlockValue, type TextBlockValue } from './text-block-value.js';
import {
  createBlockBody,
  createCanonicalBlock,
  createCanonicalExtendBlock,
  createCanonicalOverrideBlock,
  createCanonicalProgram,
  createValueNode,
  reshapedLocation,
  TEXT_PARTS,
  findPositionKey,
  isPositionKey,
  interpolateEnvVars,
  normalizeLegacyHeadingEntries,
  SYNTAX_FEATURES,
  splitImportVersion,
} from '@promptscript/core';

// ============================================================
// CST Context Types
//
// Each interface models the CST context object that Chevrotain
// passes to the corresponding visitor method. Properties are
// optional arrays because the grammar allows alternatives;
// required arrays (e.g. At: IToken[]) appear in every parse path.
// ============================================================

interface ProgramCstCtx {
  metaBlock?: CstNode[];
  inheritDecl?: CstNode[];
  useDecl?: CstNode[];
  block?: CstNode[];
  extendBlock?: CstNode[];
  overrideBlock?: CstNode[];
}

interface MetaBlockCstCtx {
  At: IToken[];
  field?: CstNode[];
}

interface InheritDeclCstCtx {
  At: IToken[];
  pathRef: CstNode[];
  paramCallList?: CstNode[];
}

interface UseDeclCstCtx {
  At: IToken[];
  pathRef: CstNode[];
  paramCallList?: CstNode[];
  Identifier?: IToken[];
  StringLiteral?: IToken[];
}

interface InlineUseCstCtx {
  At: IToken[];
  pathRef: CstNode[];
  paramCallList?: CstNode[];
  Identifier?: IToken[];
  StringLiteral?: IToken[];
}

interface BlockCstCtx {
  At: IToken[];
  Identifier: IToken[];
  LBrace: IToken[];
  blockContent: CstNode[];
}

interface ExtendBlockCstCtx {
  At: IToken[];
  dotPath: CstNode[];
  LBrace: IToken[];
  blockContent: CstNode[];
}

interface OverrideBlockCstCtx {
  At: IToken[];
  dotPath: CstNode[];
  LBrace: IToken[];
  overrideBody: CstNode[];
}

interface OverrideBodyCstCtx {
  blockContent?: CstNode[];
  value?: CstNode[];
}

interface BlockContentCstCtx {
  TextBlock?: IToken[];
  field?: CstNode[];
  restrictionItem?: CstNode[];
  inlineUse?: CstNode[];
  headerDirective?: CstNode[];
}

interface HeaderDirectiveCstCtx {
  At: IToken[];
  Identifier: IToken[];
  StringLiteral: IToken[];
}

interface RestrictionItemCstCtx {
  Dash: IToken[];
  StringLiteral: IToken[];
}

interface FieldCstCtx {
  Identifier?: IToken[];
  StringLiteral?: IToken[];
  StringType?: IToken[];
  NumberType?: IToken[];
  BooleanType?: IToken[];
  Question?: IToken[];
  Bang?: IToken[];
  value: CstNode[];
}

interface ValueCstCtx {
  StringLiteral?: IToken[];
  NumberLiteral?: IToken[];
  EnvVar?: IToken[];
  True?: IToken[];
  False?: IToken[];
  Null?: IToken[];
  TextBlock?: IToken[];
  array?: CstNode[];
  paramDefList?: CstNode[];
  object?: CstNode[];
  typeExpr?: CstNode[];
  templateExpr?: CstNode[];
  Identifier?: IToken[];
}

interface ArrayCstCtx {
  LBracket: IToken[];
  value?: CstNode[];
}

interface ObjectCstCtx {
  LBrace: IToken[];
  field?: CstNode[];
}

interface TypeExprCstCtx {
  rangeType?: CstNode[];
  enumType?: CstNode[];
  StringType?: IToken[];
  NumberType?: IToken[];
  BooleanType?: IToken[];
}

interface RangeTypeCstCtx {
  NumberLiteral: [IToken, IToken, ...IToken[]];
  Range: IToken[];
}

interface EnumTypeCstCtx {
  StringLiteral: IToken[];
  Enum: IToken[];
}

interface PathRefCstCtx {
  PathReference?: IToken[];
  RelativePath?: IToken[];
  UrlPath?: IToken[];
  SshPath?: IToken[];
}

interface DotPathCstCtx {
  Identifier: IToken[];
}

interface ParamCallListCstCtx {
  paramArg?: CstNode[];
}

interface ParamArgCstCtx {
  Identifier: IToken[];
  value: CstNode[];
}

interface ParamDefListCstCtx {
  paramDef?: CstNode[];
}

interface ParamDefCstCtx {
  Identifier: IToken[];
  Question?: IToken[];
  paramType: CstNode[];
  value?: CstNode[];
}

interface ParamTypeCstCtx {
  StringType?: IToken[];
  NumberType?: IToken[];
  BooleanType?: IToken[];
  enumType?: CstNode[];
}

interface TemplateExprCstCtx {
  Identifier: IToken[];
  TemplateOpen: IToken[];
}

interface ParsedField {
  name: string;
  value: Value;
  valueNode: ValueNode;
  loc: SourceLocation;
  optional?: boolean;
  defaultValue?: Value;
  defaultValueNode?: ValueNode;
  isParamsDef?: boolean;
  paramsDefs?: ParamDefinition[];
  replace?: boolean;
  replaceLoc?: SourceLocation;
}

interface ParsedBlockContent {
  body: BlockBody;
  replacements: ReplaceModifier[];
}

const LOC_FIELD = 'under "loc"';

/** The arrays and objects among the named nodes, undefined when there is none. */
function containerNodes(
  nodes: ReadonlyArray<[string, ValueNode | undefined]>
): Record<string, ValueNode> | undefined {
  const containers = nodes.filter(
    (entry): entry is [string, ValueNode] =>
      entry[1]?.type === 'ArrayValueNode' || entry[1]?.type === 'ObjectValueNode'
  );
  return containers.length > 0 ? Object.fromEntries(containers) : undefined;
}

function fieldNames(entries: readonly BlockEntry[]): string[] {
  return entries.flatMap((entry) => (entry.type === 'FieldEntry' ? [entry.name] : []));
}

/** The keys an @override writes at its target. */
function replacedNames(replacement: OverrideReplacement): string[] {
  if (replacement.type === 'BlockReplacement') return fieldNames(replacement.body.entries);
  return replacement.value.type === 'ObjectValueNode'
    ? replacement.value.fields.map((field) => field.name)
    : [];
}

interface ParsedRestrictionItem {
  value: string;
  markerLoc: SourceLocation;
  valueLoc: SourceLocation;
}

// Get the base visitor class from the parser
const BaseVisitor = parser.getBaseCstVisitorConstructor();

/**
 * Function type for providing environment variable values.
 * Returns the value for the given variable name, or undefined if not set.
 */
export type EnvProvider = (name: string) => string | undefined;

/** @internal */
export interface VisitorDiagnostic {
  readonly message: string;
  readonly loc: SourceLocation;
}

/**
 * Default environment provider that uses process.env.
 * This is suitable for Node.js CLI environments.
 */
const defaultEnvProvider: EnvProvider = (name: string) => process.env[name];

/** The leftmost token of a CST subtree. */
function firstToken(node: CstNode): IToken {
  let first: IToken | undefined;
  for (const child of Object.values(node.children).flat()) {
    const token = 'children' in child ? firstToken(child) : child;
    if (!first || token.startOffset < first.startOffset) first = token;
  }
  return first!;
}

/** True for the type of a parameter as an ordinary value holds it. */
function isParamTypeValue(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'TypeExpression' &&
    'kind' in value &&
    value.kind !== 'range'
  );
}

/** Why the entries of `params` are not a parameter list. Nothing is wrong with an empty one. */
function unreadParamsMessage(entries: ReadonlyArray<[string, unknown]>): string | undefined {
  if (entries.length === 0) return undefined;
  const wrong = entries.find(([, entry]) => !isParamTypeValue(entry));
  if (wrong) {
    return `Parameter "${wrong[0]}" needs one of the types string, number, boolean or enum("a", "b").`;
  }
  const special = entries.find(([name]) => !/^[A-Za-z_][\w-]*$/.test(name));
  if (special) return `Parameter name "${special[0]}" is not an identifier.`;
  return 'Parameters could not be read. Write each one once, as a name without quotes which is not a reserved word, followed by its type.';
}

/**
 * CST Visitor that transforms Concrete Syntax Tree to AST.
 */
class PromptScriptVisitor extends BaseVisitor {
  private filename: string = '<unknown>';
  private interpolateEnv: boolean = false;
  private envProvider: EnvProvider = defaultEnvProvider;
  private diagnostics: VisitorDiagnostic[] = [];
  private fieldCache = new Map<string, ParsedField>();
  private directBlockFields = new Set<string>();
  private readonly defaultNodes = new WeakMap<ParamDefinition, ValueNode>();
  private useAliases = new Set<string>();
  private syntaxFeatures: SyntaxFeatureUsage[] = [];
  /** The text block read last, whose value and location are both asked for. */
  private lastTextBlock: { token: IToken; block: TextBlockValue } | undefined;
  private syntaxVersion: string | undefined;

  constructor() {
    super();
    this.validateVisitor();
  }

  /**
   * Set the filename for source locations.
   */
  setFilename(filename: string): void {
    this.filename = filename;
  }

  /**
   * Enable or disable environment variable interpolation.
   */
  setInterpolateEnv(enabled: boolean): void {
    this.interpolateEnv = enabled;
  }

  /**
   * Set a custom environment provider function.
   * Use this to provide environment variables from sources other than process.env.
   */
  setEnvProvider(provider: EnvProvider): void {
    this.envProvider = provider;
  }

  /**
   * Reset the environment provider to the default (process.env).
   */
  resetEnvProvider(): void {
    this.envProvider = defaultEnvProvider;
  }

  resetDiagnostics(): void {
    this.diagnostics = [];
  }

  takeDiagnostics(): VisitorDiagnostic[] {
    const diagnostics = this.diagnostics;
    this.diagnostics = [];
    return diagnostics;
  }

  /**
   * Create source location from a token.
   */
  private loc(token: IToken): SourceLocation {
    return {
      file: this.filename,
      // Chevrotain tokens always have startLine/startColumn when created from source
      line: token.startLine!,
      column: token.startColumn!,
      offset: token.startOffset,
    };
  }

  private fieldKeyToken(ctx: FieldCstCtx): IToken | undefined {
    return (
      ctx.Identifier?.[0] ??
      ctx.StringLiteral?.[0] ??
      ctx.StringType?.[0] ??
      ctx.NumberType?.[0] ??
      ctx.BooleanType?.[0]
    );
  }

  private fieldCacheKey(token: IToken): string | undefined {
    if (!Number.isFinite(token.startOffset) || !Number.isFinite(token.endOffset)) {
      return undefined;
    }
    return `${token.startOffset}:${token.endOffset}`;
  }

  /**
   * program → CanonicalProgram
   */
  program(ctx: ProgramCstCtx, filename: string = '<unknown>'): CanonicalProgram {
    this.filename = filename;
    this.fieldCache.clear();
    this.directBlockFields.clear();
    this.useAliases.clear();
    this.syntaxFeatures = [];
    const meta = ctx.metaBlock ? (this.visit(ctx.metaBlock[0]!) as MetaBlock) : undefined;
    this.syntaxVersion =
      typeof meta?.fields['syntax'] === 'string' ? meta.fields['syntax'] : undefined;
    const sourceLayerId = filename;
    const declarations = [
      ...(ctx.inheritDecl ?? []),
      ...(ctx.useDecl ?? []),
      ...(ctx.block ?? []),
      ...(ctx.extendBlock ?? []),
      ...(ctx.overrideBlock ?? []),
    ]
      .map(
        (node) =>
          this.visit(node) as
            | InheritDeclaration
            | UseDeclaration
            | CanonicalBlock
            | CanonicalExtendBlock
            | CanonicalOverrideBlock
      )
      .sort((left, right) => (left.loc.offset ?? 0) - (right.loc.offset ?? 0));
    const operations: ProgramOperation[] = declarations.map((declaration) => {
      switch (declaration.type) {
        case 'InheritDeclaration':
          return {
            type: 'InheritOperation',
            declaration,
            sourceLayerId,
            loc: declaration.loc,
          };
        case 'UseDeclaration':
          return {
            type: 'UseOperation',
            declaration,
            sourceLayerId,
            loc: declaration.loc,
          };
        case 'CanonicalBlock':
          return {
            type: 'BlockOperation',
            block: declaration,
            sourceLayerId,
            loc: declaration.loc,
          };
        case 'CanonicalExtendBlock':
          return {
            type: 'ExtendOperation',
            extension: declaration,
            sourceLayerId,
            loc: declaration.loc,
          };
        case 'CanonicalOverrideBlock':
          return {
            type: 'OverrideOperation',
            override: declaration,
            sourceLayerId,
            loc: declaration.loc,
          };
      }
    });
    const inherited = operations.filter((operation) => operation.type === 'InheritOperation');
    for (const duplicate of inherited.slice(1)) {
      this.diagnostics.push({
        message: 'Only one @inherit declaration is allowed.',
        loc: duplicate.loc,
      });
    }

    return createCanonicalProgram({
      meta,
      operations,
      syntaxFeatures: this.syntaxFeatures,
      loc: { file: this.filename, line: 1, column: 1, offset: 0 },
    });
  }

  /**
   * metaBlock → MetaBlock
   */
  metaBlock(ctx: MetaBlockCstCtx): MetaBlock {
    const fields: Record<string, Value> = {};
    const fieldLocs: Record<string, SourceLocation> = {};
    const fieldNodes: [string, ValueNode][] = [];
    let params: ParamDefinition[] | undefined;

    if (ctx.field) {
      for (const fieldNode of ctx.field) {
        const reported = this.diagnostics.length;
        const field = this.visit(fieldNode) as ParsedField;
        const { name, value, loc, isParamsDef, paramsDefs } = field;
        // The first position decides the order, like the key order of `fields`.
        if (!Object.hasOwn(fieldLocs, name)) fieldLocs[name] = loc;
        this.rejectMetaMarks(fieldNode, loc, name, reported);
        if (isParamsDef && paramsDefs) {
          params = paramsDefs;
        } else {
          this.rejectUnreadParams({ name, value, loc }, reported);
          this.rejectNestedMetaMarks(field.valueNode, reported);
          fields[name] = value;
          fieldNodes.push([name, field.valueNode]);
        }
      }
    }

    const meta: MetaBlock = {
      type: 'MetaBlock',
      fields,
      fieldLocs,
      loc: this.loc(ctx.At[0]!),
    };

    if (params) {
      meta.params = params;
      meta.defaultNodes = containerNodes(
        params.map((param) => [param.name, this.defaultNodes.get(param)])
      );
    }
    meta.fieldNodes = containerNodes(fieldNodes);

    return meta;
  }

  /** The syntax tree of @meta has no place for a mark or a default, so they would get lost. */
  private rejectMetaMarks(
    field: CstNode,
    loc: SourceLocation,
    name: string,
    reported: number
  ): void {
    const { Question, Bang, value } = field.children as unknown as FieldCstCtx;
    if (this.diagnostics.length > reported || !(Question || Bang || value.length > 1)) return;
    this.reportMetaMark(name, loc);
  }

  /** The same for the fields of an object in a @meta field. */
  private rejectNestedMetaMarks(node: ValueNode, reported: number): void {
    if (this.diagnostics.length > reported) return;
    if (node.type === 'ArrayValueNode') {
      for (const element of node.elements) this.rejectNestedMetaMarks(element.value, reported);
    }
    if (node.type !== 'ObjectValueNode') return;
    for (const field of node.fields) {
      if (this.diagnostics.length > reported) return;
      if (field.optional || field.defaultValue) this.reportMetaMark(field.name, field.loc);
      else this.rejectNestedMetaMarks(field.value, reported);
    }
  }

  private reportMetaMark(name: string, loc: SourceLocation): void {
    const hint =
      name === 'params'
        ? 'Write them on a parameter, such as { name?: string } or { name: string = "x" }.'
        : 'Write only its value.';
    const field = MAY_HAVE_LOGIN.test(`"${name}`) ? 'A' : `The "${name}"`;
    this.diagnostics.push({
      message: `${field} field of @meta takes no "?", no "!" and no default. ${hint}`,
      loc,
    });
  }

  /**
   * An object in `params` which was not read as a parameter list declares nothing.
   * Say which entry stopped it, unless the field already has an error.
   */
  private rejectUnreadParams(
    { name, value, loc }: Pick<ParsedField, 'name' | 'value' | 'loc'>,
    reported: number
  ): void {
    if (name !== 'params' || this.diagnostics.length > reported) return;
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return;
    const message = unreadParamsMessage(Object.entries(value));
    if (message) this.diagnostics.push({ message, loc });
  }

  /**
   * inheritDecl → InheritDeclaration
   */
  inheritDecl(ctx: InheritDeclCstCtx): InheritDeclaration {
    const inherit: InheritDeclaration = {
      type: 'InheritDeclaration',
      path: this.visit(ctx.pathRef[0]!),
      loc: this.loc(ctx.At[0]!),
    };

    if (ctx.paramCallList) {
      inherit.params = this.visit(ctx.paramCallList[0]!);
    }

    return inherit;
  }

  /**
   * useDecl → UseDeclaration
   */
  useDecl(ctx: UseDeclCstCtx): UseDeclaration {
    const use: UseDeclaration = {
      type: 'UseDeclaration',
      path: this.visit(ctx.pathRef[0]!),
      loc: this.loc(ctx.At[0]!),
    };

    if (ctx.paramCallList) {
      use.params = this.visit(ctx.paramCallList[0]!);
    }

    if (ctx.Identifier) {
      use.alias = ctx.Identifier[0]!.image;
      this.useAliases.add(use.alias);
    }

    if (ctx.StringLiteral) {
      use.outputDir = this.parseStringLiteral(ctx.StringLiteral[0]!.image);
    }

    return use;
  }

  /**
   * inlineUse → InlineUseDeclaration
   */
  inlineUse(ctx: InlineUseCstCtx): InlineUseDeclaration {
    const decl: InlineUseDeclaration = {
      type: 'InlineUseDeclaration',
      path: this.visit(ctx.pathRef[0]!),
      loc: this.loc(ctx.At[0]!),
    };

    if (ctx.paramCallList) {
      decl.params = this.visit(ctx.paramCallList[0]!);
    }

    if (ctx.Identifier) {
      decl.alias = ctx.Identifier[0]!.image;
    }

    if (ctx.StringLiteral) {
      decl.outputDir = this.parseStringLiteral(ctx.StringLiteral[0]!.image);
    }

    return decl;
  }

  /**
   * headerDirective → PresentationEntry
   */
  headerDirective(ctx: HeaderDirectiveCstCtx): PresentationEntry {
    const directiveLoc = this.loc(ctx.At[0]!);
    const sectionToken = ctx.Identifier[1];
    const titleToken = ctx.StringLiteral[0]!;
    this.syntaxFeatures.push({
      feature: SYNTAX_FEATURES.SECTION_HEADER_OVERRIDE,
      location: directiveLoc,
    });
    return {
      type: 'PresentationEntry',
      ...(sectionToken
        ? {
            sectionId: sectionToken.image,
            sectionLoc: this.loc(sectionToken),
          }
        : {}),
      title: this.parseStringLiteral(titleToken.image),
      source: 'explicit',
      loc: directiveLoc,
      titleLoc: this.loc(titleToken),
    };
  }

  private normalizeLegacyHeading(
    blockName: string,
    entries: readonly BlockEntry[]
  ): readonly BlockEntry[] {
    const normalized = normalizeLegacyHeadingEntries(blockName, entries, this.syntaxVersion);
    if (normalized !== entries) {
      const presentation = normalized.find(
        (entry): entry is PresentationEntry =>
          entry.type === 'PresentationEntry' && entry.source === 'legacy'
      );
      if (presentation) {
        this.syntaxFeatures.push({
          feature: SYNTAX_FEATURES.SECTION_HEADER_OVERRIDE,
          location: presentation.loc,
        });
      }
    }
    return normalized;
  }

  /**
   * block → CanonicalBlock
   */
  block(ctx: BlockCstCtx): CanonicalBlock {
    const name = ctx.Identifier[0]!.image;
    const { body, replacements } = this.visit(ctx.blockContent[0]!) as ParsedBlockContent;
    const entries = this.normalizeLegacyHeading(name, body.entries);
    for (const replacement of replacements) {
      this.diagnostics.push({
        message: "The '!' replace modifier is only valid inside @extend.",
        loc: replacement.loc,
      });
    }
    return createCanonicalBlock(
      name,
      createBlockBody(entries, this.loc(ctx.LBrace[0]!)),
      this.loc(ctx.At[0]!)
    );
  }

  /**
   * extendBlock → CanonicalExtendBlock
   */
  extendBlock(ctx: ExtendBlockCstCtx): CanonicalExtendBlock {
    const targetPath = this.visit(ctx.dotPath[0]!) as string;
    const { body, replacements } = this.visit(ctx.blockContent[0]!) as ParsedBlockContent;
    const entries = targetPath.includes('.')
      ? body.entries
      : this.normalizeLegacyHeading(targetPath, body.entries);
    this.rejectPositionPath(targetPath, fieldNames(body.entries), this.loc(ctx.At[0]!));
    return createCanonicalExtendBlock(
      targetPath,
      createBlockBody(entries, this.loc(ctx.LBrace[0]!)),
      replacements,
      this.loc(ctx.At[0]!)
    );
  }

  /**
   * overrideBlock → CanonicalOverrideBlock
   */
  overrideBlock(ctx: OverrideBlockCstCtx): CanonicalOverrideBlock {
    const targetPath = this.visit(ctx.dotPath[0]!) as string;
    let replacement = this.visit(ctx.overrideBody[0]!) as OverrideReplacement;
    const directiveLoc = this.loc(ctx.At[0]!);
    this.syntaxFeatures.push({
      feature: SYNTAX_FEATURES.EXPLICIT_OVERRIDE,
      location: directiveLoc,
    });
    if (replacement.type === 'BlockReplacement' && replacement.body.entries.length === 0) {
      this.diagnostics.push({
        message: '@override requires a non-empty replacement body.',
        loc: directiveLoc,
      });
      // An empty body has no entry to take a place from
      const body = createBlockBody([], directiveLoc);
      replacement = { type: 'BlockReplacement', body, loc: directiveLoc };
    }
    this.rejectPositionPath(targetPath, replacedNames(replacement), directiveLoc);
    return createCanonicalOverrideBlock(targetPath, replacement, directiveLoc);
  }

  /**
   * overrideBody → OverrideReplacement
   */
  overrideBody(ctx: OverrideBodyCstCtx): OverrideReplacement {
    if (ctx.blockContent) {
      const { body, replacements } = this.visit(ctx.blockContent[0]!) as ParsedBlockContent;
      for (const replacement of replacements) {
        this.diagnostics.push({
          message: "The '!' replace modifier is unnecessary inside @override. Remove the modifier.",
          loc: replacement.loc,
        });
      }
      return {
        type: 'BlockReplacement',
        body,
        loc: body.loc,
      };
    }

    const valueCst = ctx.value?.[0];
    if (!valueCst) {
      /* v8 ignore next -- grammar requires one replacement value */
      throw new Error('@override replacement value is unavailable');
    }
    const value = this.visit(valueCst) as Value;
    const fallbackLoc = {
      file: this.filename,
      line: 1,
      column: 1,
      offset: 0,
    };
    const valueNode = this.createValueNodeFromCst(valueCst, value, fallbackLoc);
    return {
      type: 'ValueReplacement',
      value: valueNode,
      loc: valueNode.loc,
    };
  }

  /**
   * blockContent → ordered canonical body and replacement modifiers
   */
  blockContent(ctx: BlockContentCstCtx): ParsedBlockContent {
    const entries: Array<{ offset: number; entry: BlockEntry }> = [];
    const replacements: ReplaceModifier[] = [];
    for (const node of ctx.field ?? []) {
      const token = this.fieldKeyToken(node.children as unknown as FieldCstCtx);
      const cacheKey = token ? this.fieldCacheKey(token) : undefined;
      if (cacheKey) this.directBlockFields.add(cacheKey);
    }

    for (const token of ctx.TextBlock ?? []) {
      entries.push({
        offset: token.startOffset,
        entry: {
          type: 'TextEntry',
          text: this.parseTextBlock(token),
          loc: this.textBlockLoc(token),
        },
      });
    }

    for (const node of ctx.field ?? []) {
      const field = this.visit(node) as ParsedField;
      const entry: FieldEntry = {
        type: 'FieldEntry',
        name: field.name,
        value: field.valueNode,
        loc: field.loc,
        ...(field.optional ? { optional: true } : {}),
        ...(field.defaultValueNode ? { defaultValue: field.defaultValueNode } : {}),
      };
      entries.push({ offset: field.loc.offset ?? 0, entry });
      if (field.replace && field.replaceLoc) {
        replacements.push({
          type: 'ReplaceModifier',
          property: field.name,
          loc: field.replaceLoc,
        });
      }
    }

    for (const node of ctx.restrictionItem ?? []) {
      const item = this.visit(node) as ParsedRestrictionItem;
      entries.push({
        offset: item.markerLoc.offset ?? 0,
        entry: {
          type: 'ListEntry',
          value: createValueNode(item.value, item.valueLoc),
          loc: item.markerLoc,
        },
      });
    }

    for (const node of ctx.inlineUse ?? []) {
      const declaration = this.visit(node) as InlineUseDeclaration;
      entries.push({
        offset: declaration.loc.offset ?? 0,
        entry: {
          type: 'InlineUseEntry',
          declaration,
          loc: declaration.loc,
        },
      });
    }

    for (const node of ctx.headerDirective ?? []) {
      const entry = this.visit(node) as PresentationEntry;
      entries.push({
        offset: entry.loc.offset ?? 0,
        entry,
      });
    }

    entries.sort((left, right) => left.offset - right.offset);
    const firstLoc = entries[0]?.entry.loc ?? {
      file: this.filename,
      line: 1,
      column: 1,
      offset: 0,
    };
    return {
      body: createBlockBody(
        entries.map(({ entry }) => entry),
        firstLoc
      ),
      replacements,
    };
  }

  /**
   * restrictionItem → string
   */
  restrictionItem(ctx: RestrictionItemCstCtx): ParsedRestrictionItem {
    const token = ctx.StringLiteral[0]!;
    const value = this.parseStringLiteral(token.image);
    return {
      value,
      markerLoc: this.loc(ctx.Dash[0]!),
      valueLoc: this.stringLoc(token, value),
    };
  }

  /**
   * field → { name, value, optional, defaultValue, isParamsDef?, paramsDefs? }
   */
  field(ctx: FieldCstCtx): ParsedField {
    // Field key can be Identifier, StringLiteral, or type keywords (string, number, boolean)
    let name: string;
    if (ctx.Identifier) {
      name = ctx.Identifier[0]!.image;
    } else if (ctx.StringLiteral) {
      name = this.parseStringLiteral(ctx.StringLiteral[0]!.image);
    } else if (ctx.StringType) {
      name = 'string';
    } else if (ctx.NumberType) {
      name = 'number';
    } else if (ctx.BooleanType) {
      name = 'boolean';
    } else {
      throw new Error('Unknown field key type');
    }
    const keyToken = this.fieldKeyToken(ctx);
    if (!keyToken) {
      throw new Error('Field location is unavailable');
    }
    const cacheKey = this.fieldCacheKey(keyToken);
    const cached = cacheKey ? this.fieldCache.get(cacheKey) : undefined;
    if (cached) return cached;

    const optional = ctx.Question ? true : undefined;
    const values = ctx.value;
    const valueResult = this.visit(values[0]!);
    const defaultValue = values.length > 1 ? this.visit(values[1]!) : undefined;
    const loc = this.loc(keyToken);
    this.rejectProtoKey(name, loc);
    this.rejectLocValues(name, [valueResult, defaultValue], loc);

    // Special handling for 'params' field in @meta block
    // Check if the value was parsed as a paramDefList (returns ParamDefinition[])
    if (
      name === 'params' &&
      Array.isArray(valueResult) &&
      valueResult.length > 0 &&
      valueResult[0]?.type === 'ParamDefinition'
    ) {
      const field = {
        name,
        value: {},
        valueNode: createValueNode({}, loc),
        loc,
        isParamsDef: true,
        paramsDefs: valueResult as ParamDefinition[],
      };
      if (cacheKey) this.fieldCache.set(cacheKey, field);
      return field;
    }

    const field: ParsedField = {
      name,
      value: valueResult,
      valueNode: this.createValueNodeFromCst(values[0]!, valueResult, loc),
      loc,
    };
    if (optional) field.optional = true;
    if (defaultValue !== undefined) {
      field.defaultValue = defaultValue;
      field.defaultValueNode = this.createValueNodeFromCst(values[1]!, defaultValue, loc);
    }
    if (ctx.Bang) {
      const replaceLoc = this.loc(ctx.Bang[0]!);
      if (defaultValue !== undefined) {
        this.diagnostics.push({
          message:
            "The '!' replace modifier cannot be combined with a '= default' value. " +
            "Remove the default value or the '!' modifier.",
          loc: replaceLoc,
        });
      } else if (!cacheKey || !this.directBlockFields.has(cacheKey)) {
        this.diagnostics.push({
          message: "The '!' replace modifier is only valid on direct @extend fields.",
          loc: replaceLoc,
        });
      } else {
        field.replace = true;
        field.replaceLoc = replaceLoc;
      }
    }
    if (cacheKey) this.fieldCache.set(cacheKey, field);
    return field;
  }

  /** Assigning "__proto__" on a plain object sets its prototype instead of adding a key. */
  private rejectProtoKey(name: string, loc: SourceLocation): void {
    if (name !== '__proto__') return;
    this.diagnostics.push({
      message: 'The field name "__proto__" is reserved. Rename the field.',
      loc,
    });
  }

  private rejectLocValues(name: string, values: readonly unknown[], loc: SourceLocation): void {
    if (name !== 'loc') return;
    for (const value of values) {
      this.rejectPositionKey(findPositionKey(value), LOC_FIELD, loc);
    }
  }

  private rejectPositionKey(key: string | undefined, where: string, loc: SourceLocation): void {
    if (key === undefined) return;
    this.diagnostics.push({
      message: `The key "${key}" ${where} is reserved for source positions. Rename the key.`,
      loc,
    });
  }

  /**
   * An @extend or @override path can reach under a `loc` field without writing
   * `loc` itself, so the keys it would create there are checked too. The first
   * path segment is a block name, not a field. After a `@use` alias the second
   * one is the block name.
   */
  private rejectPositionPath(
    targetPath: string,
    written: readonly string[],
    loc: SourceLocation
  ): void {
    const segments = targetPath.split('.');
    const blockIndex = this.useAliases.has(segments[0]!) ? 1 : 0;
    // What sits under each `loc`: the next segment, or the written keys after the last one.
    const keys = segments.flatMap((segment, index) => {
      if (index <= blockIndex || segment !== 'loc') return [];
      const next = segments[index + 1];
      return next === undefined ? written : [next];
    });
    this.rejectPositionKey(keys.find(isPositionKey), LOC_FIELD, loc);
  }

  /** Overflowing literals (e.g. 400 digits) become Infinity, which no later stage can represent. */
  private parseNumber(token: IToken): number {
    const value = Number.parseFloat(token.image);
    if (Number.isFinite(value)) return value;
    this.diagnostics.push({
      message: `Number literal ${token.image.slice(0, 20)}... is too large to represent. Use a smaller number.`,
      loc: this.loc(token),
    });
    return 0;
  }

  /**
   * value → Value
   */
  value(ctx: ValueCstCtx): Value {
    if (ctx.StringLiteral) {
      return this.parseStringLiteral(ctx.StringLiteral[0]!.image);
    }

    if (ctx.NumberLiteral) {
      return this.parseNumber(ctx.NumberLiteral[0]!);
    }

    if (ctx.EnvVar) {
      const token = ctx.EnvVar[0]!;
      this.syntaxFeatures.push({
        feature: SYNTAX_FEATURES.ENV_VAR_VALUE,
        location: this.loc(token),
      });
      return this.interpolateEnv ? this.interpolateEnvVars(token.image) : token.image;
    }

    if (ctx.True) {
      return true;
    }

    if (ctx.False) {
      return false;
    }

    if (ctx.Null) {
      return null;
    }

    if (ctx.TextBlock) {
      const token = ctx.TextBlock[0]!;
      return {
        type: 'TextContent',
        value: this.parseTextBlock(token),
        loc: this.textBlockLoc(token),
      } as TextContent;
    }

    if (ctx.array) {
      return this.visit(ctx.array[0]!);
    }

    if (ctx.paramDefList) {
      // paramDefList returns ParamDefinition[] which is handled specially by field()
      return this.visit(ctx.paramDefList[0]!);
    }

    if (ctx.object) {
      return this.visit(ctx.object[0]!);
    }

    if (ctx.typeExpr) {
      return this.visit(ctx.typeExpr[0]!);
    }

    if (ctx.templateExpr) {
      return this.visit(ctx.templateExpr[0]!);
    }

    if (ctx.Identifier) {
      return ctx.Identifier[0]!.image;
    }

    throw new Error('Unknown value type');
  }

  /**
   * array → Value[]
   */
  array(ctx: ArrayCstCtx): Value[] {
    if (!ctx.value) {
      return [];
    }
    return ctx.value.map((node: CstNode) => this.visit(node));
  }

  /**
   * object → Record<string, Value>
   */
  object(ctx: ObjectCstCtx): Record<string, Value> {
    const result: Record<string, Value> = {};

    if (ctx.field) {
      for (const fieldNode of ctx.field) {
        const { name, value } = this.visit(fieldNode);
        result[name] = value;
      }
    }

    return result;
  }

  /**
   * typeExpr → TypeExpression
   */
  typeExpr(ctx: TypeExprCstCtx): TypeExpression {
    if (ctx.rangeType) {
      return this.visit(ctx.rangeType[0]!);
    }

    if (ctx.enumType) {
      return this.visit(ctx.enumType[0]!);
    }

    for (const [kind, tokens] of [
      ['string', ctx.StringType],
      ['number', ctx.NumberType],
      ['boolean', ctx.BooleanType],
    ] as const) {
      if (tokens) {
        return {
          type: 'TypeExpression',
          kind,
          loc: this.loc(tokens[0]!),
        };
      }
    }

    throw new Error('Unknown type expression');
  }

  /**
   * rangeType → TypeExpression
   */
  rangeType(ctx: RangeTypeCstCtx): TypeExpression {
    const [minToken, maxToken] = ctx.NumberLiteral;
    const min = this.parseNumber(minToken);
    const max = this.parseNumber(maxToken);

    return {
      type: 'TypeExpression',
      kind: 'range',
      constraints: { min, max },
      loc: this.loc(ctx.Range[0]!),
    };
  }

  /**
   * enumType → TypeExpression
   */
  enumType(ctx: EnumTypeCstCtx): TypeExpression {
    const options = ctx.StringLiteral.map((token: IToken) => this.parseStringLiteral(token.image));

    return {
      type: 'TypeExpression',
      kind: 'enum',
      constraints: { options },
      loc: this.loc(ctx.Enum[0]!),
    };
  }

  /**
   * pathRef → PathReference
   */
  pathRef(ctx: PathRefCstCtx): PathReference {
    if (ctx.PathReference) {
      return this.parsePathReference(ctx.PathReference[0]!);
    }

    if (ctx.RelativePath) {
      return this.parseRelativePath(ctx.RelativePath[0]!);
    }

    if (ctx.SshPath) {
      return this.parseSshPath(ctx.SshPath[0]!);
    }

    // Must be UrlPath (grammar guarantees one of the four)
    return this.parseUrlPath(ctx.UrlPath![0]!);
  }

  /**
   * dotPath → string (dot-separated path)
   */
  dotPath(ctx: DotPathCstCtx): string {
    return ctx.Identifier.map((token: IToken) => token.image).join('.');
  }

  // ============================================================
  // Template Parameter Visitor Methods
  // ============================================================

  /**
   * paramCallList → ParamArgument[]
   */
  paramCallList(ctx: ParamCallListCstCtx): ParamArgument[] {
    if (!ctx.paramArg) {
      return [];
    }
    return ctx.paramArg.map((node: CstNode) => this.visit(node));
  }

  /**
   * paramArg → ParamArgument
   */
  paramArg(ctx: ParamArgCstCtx): ParamArgument {
    const value = this.visit(ctx.value[0]!) as Value;
    const loc = this.loc(ctx.Identifier[0]!);
    this.rejectPositionKey(findPositionKey(value), 'of a template argument', loc);
    return {
      type: 'ParamArgument',
      name: ctx.Identifier[0]!.image,
      value,
      loc,
    };
  }

  /**
   * paramDefList → ParamDefinition[]
   */
  paramDefList(ctx: ParamDefListCstCtx): ParamDefinition[] {
    if (!ctx.paramDef) {
      return [];
    }
    return ctx.paramDef.map((node: CstNode) => this.visit(node));
  }

  /**
   * paramDef → ParamDefinition
   */
  paramDef(ctx: ParamDefCstCtx): ParamDefinition {
    const name = ctx.Identifier[0]!.image;
    const optional = ctx.Question !== undefined;
    const paramType = this.visit(ctx.paramType[0]!);
    const defaultValue = ctx.value ? this.visit(ctx.value[0]!) : undefined;
    this.rejectPositionKey(
      findPositionKey(defaultValue),
      'of a parameter default',
      this.loc(ctx.Identifier[0]!)
    );

    const definition: ParamDefinition = {
      type: 'ParamDefinition',
      name,
      paramType,
      optional: optional || defaultValue !== undefined,
      defaultValue,
      loc: this.loc(ctx.Identifier[0]!),
    };
    if (defaultValue !== undefined) {
      this.defaultNodes.set(
        definition,
        this.createValueNodeFromCst(ctx.value![0]!, defaultValue, definition.loc)
      );
    }
    return definition;
  }

  /**
   * paramType → ParamType
   */
  paramType(ctx: ParamTypeCstCtx): ParamType {
    if (ctx.StringType) {
      return { kind: 'string' };
    }
    if (ctx.NumberType) {
      return { kind: 'number' };
    }
    if (ctx.BooleanType) {
      return { kind: 'boolean' };
    }
    if (ctx.enumType) {
      const enumExpr = this.visit(ctx.enumType[0]!) as { constraints?: { options?: string[] } };
      return {
        kind: 'enum',
        options: enumExpr.constraints?.options ?? [],
      };
    }
    throw new Error('Unknown param type');
  }

  /**
   * templateExpr → TemplateExpression
   */
  templateExpr(ctx: TemplateExprCstCtx): TemplateExpression {
    return {
      type: 'TemplateExpression',
      name: ctx.Identifier[0]!.image,
      loc: this.loc(ctx.TemplateOpen[0]!),
    };
  }

  // ============================================================
  // Helper Methods
  // ============================================================

  private createValueNodeFromCst(
    node: CstNode,
    value: Value,
    fallbackLoc: SourceLocation
  ): ValueNode {
    const ctx = node.children as unknown as ValueCstCtx;

    if (ctx.array) {
      const arrayCtx = ctx.array[0]!.children as unknown as ArrayCstCtx;
      const values = Array.isArray(value) ? value : [];
      const elements = (arrayCtx.value ?? []).map<ArrayElementNode>((valueCst, index) => {
        const item = values[index]!;
        const itemNode = this.createValueNodeFromCst(valueCst, item, fallbackLoc);
        return {
          type: 'ArrayElementNode',
          value: itemNode,
          loc: itemNode.loc,
        };
      });
      return {
        type: 'ArrayValueNode',
        elements,
        loc: this.loc(arrayCtx.LBracket[0]!),
      } satisfies ArrayValueNode;
    }

    if (ctx.object) {
      const objectCtx = ctx.object[0]!.children as unknown as ObjectCstCtx;
      const fields = (objectCtx.field ?? []).map((fieldCst) => {
        const field = this.visit(fieldCst) as ParsedField;
        return {
          type: 'ObjectFieldNode' as const,
          name: field.name,
          value: field.valueNode,
          loc: field.loc,
          ...(field.optional && { optional: true }),
          ...(field.defaultValueNode && { defaultValue: field.defaultValueNode }),
        };
      });
      return {
        type: 'ObjectValueNode',
        fields,
        loc: this.loc(objectCtx.LBrace[0]!),
      };
    }

    return createValueNode(value, this.valueCstLocation(ctx, value, fallbackLoc));
  }

  /** A string with escaped line breaks has more lines than the file. */
  private stringLoc(token: IToken, value: string): SourceLocation {
    const escaped = value.split('\n').length > token.image.split('\n').length;
    return escaped ? reshapedLocation(value, this.loc(token)) : this.loc(token);
  }

  private valueCstLocation(
    ctx: ValueCstCtx,
    value: Value,
    fallbackLoc: SourceLocation
  ): SourceLocation {
    const token =
      ctx.StringLiteral?.[0] ??
      ctx.NumberLiteral?.[0] ??
      ctx.True?.[0] ??
      ctx.False?.[0] ??
      ctx.Null?.[0] ??
      ctx.TextBlock?.[0] ??
      ctx.EnvVar?.[0] ??
      ctx.Identifier?.[0];
    if (token && token === ctx.StringLiteral?.[0]) {
      return this.stringLoc(token, value as string);
    }
    if (token) return token === ctx.TextBlock?.[0] ? this.textBlockLoc(token) : this.loc(token);

    // Both expression kinds locate themselves by their first token. Reading it from the CST
    // avoids visiting the expression a second time, which would repeat its diagnostics.
    const nested = ctx.typeExpr?.[0] ?? ctx.templateExpr?.[0];
    return nested ? this.loc(firstToken(nested)) : fallbackLoc;
  }

  /** Location of the first character of the text, or of the quotes when it is empty. */
  private textBlockLoc(token: IToken): SourceLocation {
    const loc = this.loc(token);
    const quotes = longFenceLength(token.image) ?? 3;
    const body = token.image.slice(quotes, -quotes);
    if (body.trim() === '') return loc;
    const { value, offset, moved } = this.readTextBlock(token);
    const before = token.image.slice(0, quotes + offset);
    const breaks = before.split('\n');
    const last = breaks.at(-1)!;
    const start = {
      ...loc,
      line: loc.line + breaks.length - 1,
      column: breaks.length === 1 ? loc.column + before.length : last.length + 1,
      offset: token.startOffset + before.length,
    };
    if (!moved) return start;
    const from = { part: { text: moved.source, loc: start }, edits: moved.edits };
    return { ...start, [TEXT_PARTS]: [{ text: value, loc: start, from }] };
  }

  /** Read a text block once for its value and its location, which are asked for in a row. */
  private readTextBlock(token: IToken): TextBlockValue {
    if (this.lastTextBlock?.token !== token) {
      const quotes = longFenceLength(token.image) ?? 3;
      const block = readTextBlockValue(token.image.slice(quotes, -quotes));
      this.lastTextBlock = { token, block };
    }
    return this.lastTextBlock.block;
  }

  private parseTextBlock(token: IToken): string {
    const fence = longFenceLength(token.image);
    if (fence !== undefined) {
      this.syntaxFeatures.push({
        feature: SYNTAX_FEATURES.LONG_TEXT_FENCE,
        location: this.loc(token),
      });
    }
    let { value } = this.readTextBlock(token);
    if (this.interpolateEnv) {
      value = this.interpolateEnvVars(value);
    }
    return value;
  }

  /**
   * Parse a string literal, handling escape sequences.
   */
  private parseStringLiteral(raw: string): string {
    // Remove quotes
    const inner = raw.slice(1, -1);
    // Consume each supported escape once so an escaped backslash cannot start another escape.
    let result = inner.replace(/\\([ntr"'\\])/g, (_match: string, escaped: string): string => {
      switch (escaped) {
        case 'n':
          return '\n';
        case 't':
          return '\t';
        case 'r':
          return '\r';
        default:
          return escaped;
      }
    });

    // Interpolate environment variables if enabled
    if (this.interpolateEnv) {
      result = this.interpolateEnvVars(result);
    }

    return result;
  }

  /**
   * Interpolate environment variables in a string.
   * Supports ${VAR} and ${VAR:-default} syntax.
   * For missing variables without default: warns and returns empty string.
   */
  private interpolateEnvVars(text: string): string {
    return interpolateEnvVars(text, this.envProvider);
  }

  /**
   * Parse an absolute path reference (@namespace/path[@scope/name][@version]).
   */
  private parsePathReference(token: IToken): PathReference {
    const raw = token.image;
    const withoutAt = raw.slice(1); // Remove leading @

    const { path: pathPart, version } = splitImportVersion(withoutAt);
    const segments = pathPart.split('/');
    const namespace = segments[0];

    return {
      type: 'PathReference',
      raw,
      namespace,
      segments: segments.slice(1),
      version,
      isRelative: false,
      loc: this.loc(token),
    };
  }

  /**
   * Parse a relative path reference (./path or ../path).
   */
  private parseRelativePath(token: IToken): PathReference {
    const raw = token.image;
    const segments = raw.split('/').filter((s) => s !== '.' && s !== '..');

    return {
      type: 'PathReference',
      raw,
      segments,
      isRelative: true,
      loc: this.loc(token),
    };
  }

  /**
   * Parse a URL-style path reference (domain.tld/org/repo/path[@scope/name][@version]).
   */
  private parseUrlPath(token: IToken): PathReference {
    const raw = token.image;
    const { path: pathPart, version } = splitImportVersion(raw);

    const segments = pathPart.split('/');
    return {
      type: 'PathReference',
      raw,
      segments,
      version,
      isRelative: false,
      loc: this.loc(token),
    };
  }

  /**
   * Parse an SCP-style Git path (git@host:org/repo[/path][@version]).
   */
  private parseSshPath(token: IToken): PathReference {
    const raw = token.image;
    const { path: pathPart, version } = splitImportVersion(raw);
    const [host, repoPath = ''] = splitOnce(pathPart, ':');

    return {
      type: 'PathReference',
      raw,
      segments: [host, ...repoPath.split('/')],
      version,
      isRelative: false,
      loc: this.loc(token),
    };
  }
}

/** Split on the first occurrence of a separator. */
function splitOnce(value: string, separator: string): [string, string?] {
  const index = value.indexOf(separator);
  if (index === -1) return [value];
  return [value.slice(0, index), value.slice(index + 1)];
}

/**
 * Create an isolated visitor instance for one parse request.
 *
 * The visitor stores interpolation settings, environment providers,
 * diagnostics, and transformation caches on the instance.
 */
export function createVisitor(): PromptScriptVisitor {
  return new PromptScriptVisitor();
}

/**
 * Legacy visitor instance kept for direct consumers of the parser API.
 *
 * Parse helpers use createVisitor() so request state never leaks between calls.
 *
 * @deprecated Shared instance: interpolation settings, environment providers, and
 * diagnostics accumulate on the visitor, so concurrent or reentrant use
 * cross-contaminates results. Call {@link createVisitor} to obtain an instance
 * scoped to one parse request.
 */
export const visitor = createVisitor();
