import { posix } from 'node:path';
import type {
  Block,
  BlockContent,
  CanonicalProgram,
  PrettierMarkdownOptions,
  Program,
  Value,
} from '@promptscript/core';
import {
  dedentText,
  isSkillIncluded as isIncludedByConfig,
  indentOf,
  removeFencedColumns,
  fenceColumnOf,
  removeTextColumns,
  indentWidth,
  createNativeAgentNameMap,
  DEFAULT_PRETTIER_OPTIONS,
  isPortablePathSegment,
  reconcileBlockBody,
  toNativeAgentName,
  toLegacyProgram,
  valueNodeToValue,
  isTextContent,
  isParserNode,
  trimText as trimRawText,
} from '@promptscript/core';
import { applyAgentTargeting } from './agent-targeting.js';
import { yamlDoubleQuotedScalar, yamlScalarKeptIfExact } from './yaml-scalar.js';
import {
  createFenceTracker,
  endsInFence,
  fenceMarker,
  type FenceLine,
  createLineTracker,
  isListLine,
  createIndentCleaner,
  trimBlankLines,
  trimOutsideCodeFences,
  trimText,
  outdentLines,
} from './code-fences.js';
import {
  escapeOutsideCode,
  escapeOutsideCodeSpans,
  escapePairsOutsideCodeSpans,
} from './code-spans.js';
import { ConventionRenderer } from './convention-renderer.js';
import { StandardsExtractor } from './extractors/index.js';
import { isParagraph } from './block-start.js';
import { bulletList, stripListMarker } from './list-item.js';
import {
  blockText,
  entriesFirst,
  joinValues,
  labelled,
  nodeContent,
  nodeText,
} from './node-text.js';
import { mapParagraphs } from './paragraphs.js';
import { blockFrontmatter } from './raw-frontmatter.js';
import { referenceProvenance } from './reference-provenance.js';
import { resolveSectionTitle, resolveSourceSectionTitle } from './section-title-resolver.js';
import { textEntries } from './text-entries.js';
import type {
  FormatOptions,
  Formatter,
  FormatterOutput,
  SkillFileConfig,
  SkillExample,
} from './types.js';

/** Link and diagram example used when `@standards` declares none. */
export const CONVENTIONAL_COMMITS_URL = 'https://www.conventionalcommits.org/';
export const DEFAULT_DIAGRAM_EXAMPLE =
  '```mermaid\nflowchart LR\n  A[Input] --> B[Process] --> C[Output]\n```';

/**
 * Return true when the name has no path traversal sequences or path separators.
 *
 * @internal
 */
export function isSafeFileName(name: string): boolean {
  return (
    !name.includes('..') &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('\u007f') &&
    isPortablePathSegment(name)
  );
}

/**
 * Return true when the `includeSkills` filter of the target allows the skill.
 *
 * @internal
 */
export function isSkillIncluded(name: string, options?: FormatOptions): boolean {
  return isIncludedByConfig(name, options?.targetConfig);
}

/**
 * A text without the blocks at its end, or nothing when it ends with none of them. A block
 * stands after a blank line, outside of a code block.
 */
function stripTrailingBlocks(text: string, blocks: readonly string[]): string | undefined {
  const lines = text.split('\n');
  const kinds = lines.map(createFenceTracker(lines));
  let rest = text;
  let count = lines.length;
  for (;;) {
    const block = blocks.find((item) => rest === item || rest.endsWith(`\n\n${item}`));
    if (block === undefined) break;
    const start = count - block.split('\n').length;
    // The same text inside a code block of the body is no copy
    if (kinds[start] !== 'text') break;
    const head = rest.slice(0, rest.length - block.length).trimEnd();
    count = head === '' ? 0 : head.split('\n').length;
    rest = head;
  }
  return rest === text ? undefined : rest;
}

/**
 * Prose as what Prettier does not change in it: a list marker, an underscore of emphasis, an
 * escape and white space are written in one way. An underscore inside of a word is text.
 */
function normalizeProse(text: string): string {
  return text
    .trim()
    .replace(/^[-+*](?=\s)/, '-')
    .replace(/^(\d+)\)(?=\s)/, '$1.')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '*')
    .replace(/\s+/g, ' ');
}

/**
 * The parts of a markdown text to compare: each heading, the prose between headings and code,
 * and each line of a code block with its kind, so a fence inside of a longer one is not a fence.
 */
function comparableBlocks(text: string): string[] {
  const lines = text.split('\n');
  const kinds = lines.map(createFenceTracker(lines));
  const blocks: string[] = [];
  let prose: string[] = [];
  const endProse = (): void => {
    const joined = normalizeProse(prose.join(' '));
    if (joined) blocks.push(`text:${joined}`);
    prose = [];
  };
  lines.forEach((line, index) => {
    const isText = kinds[index] === 'text';
    const isHeading = isText && /^ {0,3}#/.test(line);
    if (!isText || isHeading) endProse();
    // Spaces at the end of a line are not kept in the file
    if (isText) prose.push(line);
    else blocks.push(`${kinds[index]}:${line.trimEnd()}`);
    if (isHeading) endProse();
  });
  endProse();
  return blocks;
}

/**
 * Abstract base formatter with common helper methods.
 * Extend this class to create new formatter implementations.
 */
export abstract class BaseFormatter implements Formatter {
  abstract readonly name: string;
  abstract readonly outputPath: string;
  abstract readonly description: string;
  abstract readonly defaultConvention: string;
  abstract format(ast: Program, options?: FormatOptions): FormatterOutput;

  /**
   * Canonical entry point for legacy implementations.
   *
   * Subclasses can override this method to consume ordered canonical entries
   * directly. Until then, keep the compatibility projection isolated here.
   */
  formatCanonical(ast: CanonicalProgram, options?: FormatOptions): FormatterOutput {
    return this.format(toLegacyProgram(ast, { preserveCanonicalBody: true }), options);
  }

  /**
   * True while a `format` call runs with `verbatimMarkdown`. Then
   * `normalizeMarkdownForPrettier` only strips the indentation of the block.
   */
  private verbatimMarkdown = false;

  /**
   * Call first in `format`, so markdown helpers know whether to keep the text
   * as written. The state is reset on every call.
   */
  protected startFormat(options?: FormatOptions): void {
    this.verbatimMarkdown = options?.verbatimMarkdown === true;
  }

  /**
   * Shared standards extractor for consistent extraction across all formatters.
   */
  protected readonly standardsExtractor = new StandardsExtractor();

  /**
   * Create a convention renderer for this formatter.
   * Uses the provided convention from options or falls back to the default.
   */
  protected createRenderer(options?: FormatOptions): ConventionRenderer {
    const convention = options?.convention ?? this.defaultConvention;
    return new ConventionRenderer({
      convention,
      prettier: options?.prettier,
      verbatim: options?.verbatimMarkdown === true,
    });
  }

  /**
   * Get resolved Prettier options, merging provided options with defaults.
   */
  protected getPrettierOptions(options?: FormatOptions): Required<PrettierMarkdownOptions> {
    return {
      ...DEFAULT_PRETTIER_OPTIONS,
      ...options?.prettier,
    };
  }

  /** Blocks whose values are data, where a text block means the same as a string. */
  private static readonly DATA_BLOCKS: ReadonlySet<string> = new Set([
    'context',
    'knowledge',
    'restrictions',
    'standards',
  ]);

  /** Blocks which print their dash entries and `items` as one list. */
  private static readonly LIST_BLOCKS: ReadonlySet<string> = new Set([
    'context',
    'knowledge',
    'standards',
  ]);

  /**
   * Replace AST nodes in block values with their text, so no section ever
   * prints a node. Type names and placeholders are replaced in every block,
   * text block values (`key: """..."""`) only in data blocks: in blocks such as
   * `@shortcuts` a text block can mean a command. The parser already removed
   * the common indentation, so what is left has a meaning.
   */
  protected resolveTextValues(ast: Program): Program {
    const blocks = ast.blocks.map((block): Block => {
      const { content } = block;
      if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return block;
      const isData = BaseFormatter.DATA_BLOCKS.has(block.name);
      const properties = this.plainValue(content.properties, isData) as Record<string, Value>;
      const listItems = content.listItems?.map((item) => this.plainValue(item, isData));
      const resolved = { ...content, properties, ...(listItems && { listItems }) };
      // It is a section of its own, so the first line keeps its indentation
      const architecture = content.properties['architecture'];
      if (block.name === 'context' && architecture && isTextContent(architecture)) {
        properties['architecture'] = trimRawText(architecture.value);
      }
      // Dash entries are apart from `items` only when a field has that name. In a
      // block which prints a list both are that list, the entries first. In other
      // blocks `items` is a name like any other, and @restrictions reads the two.
      if (listItems && BaseFormatter.LIST_BLOCKS.has(block.name)) {
        properties['items'] = entriesFirst(listItems, properties['items']);
        delete resolved.listItems;
      }
      return { ...block, content: resolved };
    });
    return { ...ast, blocks };
  }

  private plainValue(value: Value, isData: boolean): Value {
    if (Array.isArray(value)) return value.map((item) => this.plainValue(item, isData));
    if (value === null || typeof value !== 'object') return value;
    if (isTextContent(value)) return isData ? blockText(value.value) : value;
    const node = nodeText(value);
    if (node !== undefined) return node;
    const content = nodeContent(value);
    if (content !== undefined) return this.plainValue(content, isData);
    const entries = Object.entries(value as Record<string, Value>);
    return Object.fromEntries(entries.map(([key, item]) => [key, this.plainValue(item, isData)]));
  }

  /**
   * Get the output path, respecting options override.
   */
  protected getOutputPath(options?: FormatOptions): string {
    return options?.outputPath ?? this.outputPath;
  }

  /**
   * Find a block by name, ignoring internal blocks (starting with __).
   */
  protected findBlock(ast: Program, name: string): Block | undefined {
    return ast.blocks.find((b) => b.name === name && !b.name.startsWith('__'));
  }

  /**
   * Extract text from block content.
   */
  protected extractText(content: BlockContent): string {
    switch (content.type) {
      case 'TextContent':
        return trimText(content.value);
      case 'MixedContent':
        return trimText(content.text?.value ?? '');
      default:
        return '';
    }
  }

  /**
   * Free-form `@standards` text, from the legacy text form or written next to
   * keys, ready to embed under a section heading.
   */
  protected standardsText(ast: Program, headingLevel = 3): string {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return '';
    const text = this.extractText(standards.content);
    const shifted = this.shiftHeadingsToMinLevel(text, headingLevel);
    return trimText(this.normalizeMarkdownForPrettier(shifted));
  }

  /**
   * Keys and list entries of `@knowledge`, which its free text does not hold.
   * They get a Knowledge title, unless the text above already opened one that
   * the source declared.
   */
  protected knowledgeFields(
    ast: Program,
    textSection: string | null
  ): { title?: string; items: string[] } | null {
    const knowledge = this.findBlock(ast, 'knowledge');
    if (!knowledge) return null;
    const { content } = knowledge;
    const listItems =
      content.type === 'ObjectContent' || content.type === 'MixedContent'
        ? (content.listItems ?? [])
        : [];
    // The parser keeps dash list entries under `items`; they need no label.
    const props = this.getProps(content);
    const field = props['items'];
    const entries = Array.isArray(field) ? [...listItems, ...field] : listItems;
    const items = entries.map((item) => this.standardsExtractor.stringify(item));
    const knownKeys = new Set(Array.isArray(field) ? ['items'] : []);
    this.appendGenericStandardItems(items, props, knownKeys);
    if (items.length === 0) return null;
    const titled = textSection !== null && resolveSourceSectionTitle(ast, 'knowledge');
    return { title: titled ? undefined : resolveSectionTitle(ast, 'knowledge'), items };
  }

  /**
   * The @knowledge text section and its fields, in output order. Under a
   * declared title the fields come first, so no subsection of the text takes
   * them.
   */
  protected knowledgeSections(
    text: string | null,
    fields: { title?: string; items: string[] } | null,
    render: (fields: { title?: string; items: string[] }) => string
  ): string[] {
    const sections = text ? [text] : [];
    if (!fields) return sections;
    if (!text || fields.title) return [...sections, render(fields)];
    const [header = '', ...body] = text.split('\n');
    const rest = body.join('\n').replace(/^\n+/, '');
    return [`${header}\n\n${render(fields).trimEnd()}\n\n${rest}`];
  }

  /**
   * `knowledgeSections` rendered with the target's convention.
   */
  protected renderKnowledgeSections(
    ast: Program,
    text: string | null,
    renderer: ConventionRenderer
  ): string[] {
    // XML sections never take the declared title, so the fields keep their own.
    const isXml = renderer.getConvention().name === 'xml';
    const fields = this.knowledgeFields(ast, isXml ? null : text);
    return this.knowledgeSections(text, fields, ({ title, items }) => {
      const list = renderer.renderList(items);
      return (title ? renderer.renderSection(title, list) : renderer.escapeText(list)) + '\n';
    });
  }

  /**
   * Get a specific property from block content.
   */
  protected getProp(content: BlockContent, key: string): Value | undefined {
    switch (content.type) {
      case 'ObjectContent':
        return content.properties[key];
      case 'MixedContent':
        return content.properties[key];
      default:
        return undefined;
    }
  }

  /**
   * Get all properties from block content.
   */
  protected getProps(content: BlockContent): Record<string, Value> {
    switch (content.type) {
      case 'ObjectContent':
        return content.properties;
      case 'MixedContent':
        return content.properties;
      default:
        return {};
    }
  }

  /**
   * Format standards list from array of values (pass-through).
   * Returns array of strings for rendering as bullet list.
   */
  protected formatStandardsList(items: Value): string[] {
    if (!Array.isArray(items)) return [];
    return items.map((item) => this.valueToString(item)).filter((s) => s.length > 0);
  }

  /**
   * Format an array as comma-separated string.
   */
  protected formatArray(arr: unknown[]): string {
    return arr.map(String).join(', ');
  }

  /**
   * Truncate string to max length with ellipsis.
   */
  protected truncate(str: string, max: number): string {
    return str.length > max ? str.substring(0, max - 3) + '...' : str;
  }

  /**
   * Get meta field value as string.
   */
  protected getMetaField(ast: Program, key: string): string | undefined {
    const value = ast.meta?.fields?.[key];
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
    return undefined;
  }

  /**
   * Extract array elements from block content.
   */
  protected getArrayElements(
    content: BlockContent,
    textEntry: (line: string) => string = stripListMarker
  ): Value[] {
    if (content.type === 'ArrayContent') {
      return content.elements;
    }
    if (content.type === 'ObjectContent' || content.type === 'MixedContent') {
      const fieldItems = content.properties['items'];
      const textItems =
        content.type === 'MixedContent' && content.text
          ? textEntries(content.text.value, textEntry)
          : [];
      return [
        ...textItems,
        ...(Array.isArray(fieldItems) ? fieldItems : []),
        ...(content.listItems ?? []),
      ];
    }
    return [];
  }

  protected getBlockArrayElements(
    block: Block,
    textEntry: (line: string) => string = stripListMarker
  ): Value[] {
    if (!block.canonicalBody) return this.getArrayElements(block.content, textEntry);

    const body = reconcileBlockBody(block.canonicalBody, block.content);
    const result: Value[] = [];
    for (const entry of body.entries) {
      if (entry.type === 'TextEntry') {
        result.push(...textEntries(entry.text, textEntry));
      } else if (entry.type === 'ListEntry') {
        result.push(valueNodeToValue(entry.value));
      } else if (entry.type === 'FieldEntry' && entry.name === 'items') {
        const value = valueNodeToValue(entry.value);
        if (Array.isArray(value)) result.push(...value);
      }
    }
    return result;
  }

  /**
   * Entries of `@restrictions`, then its named fields as `Label: value`.
   * `transform` rewords an entry for the target. Fields keep their wording.
   */
  protected restrictionItems(
    block: Block,
    transform: (text: string) => string = (text) => text
  ): string[] {
    const { content } = block;
    // A rule line in a text block is not an entry.
    const textEntry = (line: string): string => {
      const entry = stripListMarker(line);
      return entry === '---' ? '' : entry;
    };
    const listed =
      content.type === 'TextContent' && !block.canonicalBody
        ? this.getArrayElements(
            { type: 'MixedContent', text: content, properties: {}, loc: content.loc },
            textEntry
          )
        : this.getBlockArrayElements(block, textEntry);
    const items = listed
      .map((entry) => transform(this.standardsExtractor.stringify(entry)))
      .filter((entry) => entry.length > 0);
    const props = this.getProps(content);
    // The parser keeps dash list entries under `items`, they are printed above.
    this.appendGenericStandardItems(
      items,
      props,
      new Set(Array.isArray(props['items']) ? ['items'] : [])
    );
    return items;
  }

  /** A dash list with its Markdown escaped, unless the text is kept as written. */
  protected markdownList(items: readonly string[]): string {
    return this.escapeMarkdown(bulletList(items));
  }

  /** Escape Markdown text outside code, unless the text is kept as written. */
  protected escapeMarkdown(text: string): string {
    return this.verbatimMarkdown ? text : escapeOutsideCode(text);
  }

  /**
   * Convert value to string representation.
   */
  protected valueToString(value: Value): string {
    if (value === null) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }
    if (Array.isArray(value)) {
      return joinValues(value.map((v) => this.valueToString(v)));
    }
    // Bodies are written as they are, so no fence is repaired here
    return isTextContent(value) ? trimRawText(value.value) : '';
  }

  /**
   * Convert a description to text. It is prose, also when it starts with an indent.
   */
  protected descriptionText(value: Value): string {
    return this.valueToString(value).trim();
  }

  /**
   * Extract a stable one-line summary from any supported shortcut value.
   */
  protected shortcutSummary(value: Value, fallback = ''): string {
    if (value && typeof value === 'object' && !Array.isArray(value) && !isTextContent(value)) {
      const shortcut = value as Record<string, Value>;
      for (const candidate of [shortcut['description'], shortcut['content']]) {
        if (candidate === undefined) continue;
        const summary = this.valueToString(candidate).split('\n')[0]?.trim() ?? '';
        if (summary.length > 0) return summary;
      }
      return fallback;
    }

    return this.valueToString(value).split('\n', 1)[0]!.trim();
  }

  /**
   * Whether the `@context` block's text is consumed by the project/intro
   * fallback. Must mirror the project() and intro() consumption conditions
   * exactly, otherwise the context section would either duplicate the text
   * (predicate too narrow) or drop it entirely (predicate too wide).
   */
  protected contextTextConsumedByProject(ast: Program): boolean {
    const identity = this.findBlock(ast, 'identity');
    if (identity) return false;
    const context = this.findBlock(ast, 'context');
    if (!context) return false;
    if (resolveSourceSectionTitle(ast, 'context')) return false;
    const projectTitle = resolveSourceSectionTitle(ast, 'project');
    return context.content.type === 'MixedContent' || projectTitle !== undefined;
  }

  /**
   * `@context` keys that already have a dedicated rendering path. Anything
   * outside this set is generic and must be surfaced by the context section.
   */
  protected static readonly CONTEXT_RENDERED_KEYS: ReadonlySet<string> = new Set([
    'languages',
    'runtime',
    'techStack',
    'tech-stack',
    'architecture',
  ]);

  /**
   * Escape a value for use inside a double-quoted YAML scalar. A raw line break would
   * fold into a space, or end the frontmatter in front of a `---` line.
   */
  protected yamlQuoted(value: string): string {
    return value
      .replaceAll('\\', '\\\\')
      .replaceAll('"', String.raw`\"`)
      .replaceAll(/(?!\t)\p{Cc}/gu, (char) => {
        if (char === '\n') return String.raw`\n`;
        if (char === '\r') return String.raw`\r`;
        return String.raw`\u${char.codePointAt(0)!.toString(16).padStart(4, '0')}`;
      });
  }

  /**
   * Read the `architecture` property of `@context`. It stands in the Architecture section in
   * front of the `## Architecture` heading of the block text, when a source has both.
   */
  protected contextArchitectureProperty(ast: Program): string | null {
    const context = this.findBlock(ast, 'context');
    if (!context) return null;
    const value = this.getProp(context.content, 'architecture');
    if (value === undefined) return null;
    const rendered = this.standardsExtractor.stringify(value);
    return rendered.length > 0 ? rendered : null;
  }

  /**
   * The body of the Architecture section: the `architecture` property of `@context`, then the
   * `## Architecture` section of its text. Returns null when there is neither.
   *
   * @param normalize - How the target writes the lines of the section
   */
  protected architectureBody(ast: Program, normalize: (text: string) => string): string | null {
    const context = this.findBlock(ast, 'context');
    if (!context) return null;

    const text = this.extractText(context.content);
    const section = this.extractSectionWithCodeBlock(text, '## Architecture');
    const property = this.contextArchitectureProperty(ast);
    const parts = property ? [property] : [];
    if (section) parts.push(this.sectionBody(section, '## Architecture', normalize));
    return parts.length > 0 ? parts.join('\n\n') : null;
  }

  /**
   * Render `@context` properties that no dedicated section consumes as
   * `Label: value` items, so structured context is never silently dropped.
   */
  protected contextPropertyItems(ast: Program, alsoRenderedKeys: readonly string[] = []): string[] {
    const context = this.findBlock(ast, 'context');
    if (!context) return [];

    const items: string[] = [];
    for (const [key, value] of Object.entries(this.getProps(context.content))) {
      if (BaseFormatter.CONTEXT_RENDERED_KEYS.has(key)) continue;
      if (alsoRenderedKeys.includes(key)) continue;
      // Only an object-shaped `monorepo` reaches the tech-stack subsection; a
      // scalar has no dedicated surface and would otherwise be dropped.
      if (
        key === 'monorepo' &&
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value)
      )
        continue;
      if (value === null || value === undefined || value === false) continue;
      if (value === true) {
        items.push(this.humanizeLabel(key));
        continue;
      }
      const rendered = this.standardsExtractor.stringify(value);
      if (rendered) items.push(labelled(this.humanizeLabel(key), rendered));
    }
    return items;
  }

  /**
   * Collect `@context` tech-stack entries from every supported shape:
   * an explicit `techStack` list plus the `languages`/`runtime`/`monorepo`
   * properties.
   */
  protected extractContextTechStackItems(props: Record<string, Value>): string[] {
    const items: string[] = [];

    const techStack = props['techStack'];
    if (techStack) {
      items.push(
        ...(Array.isArray(techStack) ? techStack : [techStack])
          .map((entry) => this.valueToString(entry))
          .filter((entry) => entry.length > 0)
      );
    }

    const languages = props['languages'];
    if (languages) {
      items.push(...(Array.isArray(languages) ? languages : [languages]).map(String));
    }

    const runtime = props['runtime'];
    if (runtime) items.push(this.valueToString(runtime));

    const monorepo = props['monorepo'];
    if (monorepo && typeof monorepo === 'object' && !Array.isArray(monorepo)) {
      const mr = monorepo as Record<string, Value>;
      if (mr['tool'] && mr['packageManager']) {
        items.push(
          `${this.valueToString(mr['tool'])} + ${this.valueToString(mr['packageManager'])}`
        );
      }
    }

    return items;
  }

  /**
   * Resolve a documentation-standard entry that accepts either a boolean flag
   * or author-supplied prose. A string value is authoritative and replaces the
   * target's default phrasing, so authored text is never silently discarded.
   */
  protected documentationItem(value: Value | undefined, defaultText: string): string | null {
    if (value === undefined || value === null || value === false) return null;
    if (typeof value === 'string' || isParserNode(value)) {
      const authored = blockText(this.valueToString(value));
      return authored.length > 0 ? authored : null;
    }
    return value ? defaultText : null;
  }

  /**
   * Append generic `Label: value` items for standards keys not handled by
   * the known-key rendering in a section method. Keeps custom @standards
   * keys (git/config/documentation/diagrams) visible in monolith output.
   * Skips null/undefined/false; renders bare labels for true.
   */
  protected appendGenericStandardItems(
    items: string[],
    props: Record<string, Value>,
    knownKeys: ReadonlySet<string>
  ): void {
    for (const [key, value] of Object.entries(props)) {
      if (knownKeys.has(key)) continue;
      if (value === null || value === undefined || value === false) continue;
      if (value === true) {
        items.push(this.humanizeLabel(key));
        continue;
      }
      const rendered = this.standardsExtractor.stringify(value);
      if (rendered) items.push(labelled(this.humanizeLabel(key), rendered));
    }
  }

  /**
   * The link for a commit format. A declared reference is the target only when
   * it reads as a URL or a path; `linked` is false for any other text.
   */
  protected commitLink(reference: Value | undefined): { url: string; linked: boolean } {
    const declared = reference === undefined ? '' : this.valueToString(reference);
    const linked = /[./#]/.test(declared) && !/\s/.test(declared);
    return { url: linked ? declared : CONVENTIONAL_COMMITS_URL, linked };
  }

  /**
   * `applyAgentTargeting` with the text values resolved.
   */
  protected targetedAst(
    input: Program,
    options: FormatOptions | undefined,
    target: string = this.name
  ): Program {
    return this.resolveTextValues(applyAgentTargeting(input, target, options?.targetConfig));
  }

  /**
   * @standards.git as the items that link the commit format (GitHub,
   * Antigravity).
   */
  protected linkedGitItems(git: Record<string, Value>): string[] {
    const items: string[] = [];
    const { format, types, scope, example, maxSubjectLength } = git;
    const link = this.commitLink(git['reference']);
    if (format) {
      const text = this.valueToString(format);
      items.push(
        isParagraph(text)
          ? `Use [${text}](${link.url}) format`
          : labelled(`Use [this format](${link.url})`, text)
      );
    }
    if (maxSubjectLength) {
      const length = this.valueToString(maxSubjectLength);
      items.push(`Keep commit message subject line max ${length} characters`);
    }
    items.push('Format: `<type>(<scope>): <description>`');
    if (Array.isArray(types)) {
      const names = types.map(String);
      const written = names.map((name) => (isParagraph(name) ? `\`${name}\`` : name));
      items.push(labelled('Types', joinValues(written)));
    }
    if (scope) items.push(labelled('Scope', this.standardsExtractor.stringify(scope)));
    if (example) items.push(this.commitExample(example));

    const known = ['format', 'maxSubjectLength', 'scope', 'example'];
    if (Array.isArray(types)) known.push('types');
    // A linked reference already shows, so it gets no line of its own.
    if (format && link.linked) known.push('reference');
    this.appendGenericStandardItems(items, git, new Set(known));
    return items;
  }

  /** The example of a commit message. One with a body or a list is no inline code, but a block. */
  private commitExample(example: Value): string {
    const text = this.standardsExtractor.stringify(example);
    if (isParagraph(text)) return `Example: \`${text}\``;
    const lines = text.split('\n');
    const isFence = fenceMarker(String(lines[0])) !== undefined && !endsInFence(lines);
    return labelled('Example', isFence ? text : this.renderCodeFence(text));
  }

  /**
   * @standards.git as `Label: value` items.
   */
  protected gitFieldItems(git: Record<string, Value>): string[] {
    const items: string[] = [];
    const { format, types, scope, example } = git;
    if (format) items.push(labelled('Format', this.valueToString(format)));
    if (Array.isArray(types)) items.push(labelled('Types', joinValues(types.map(String))));
    if (scope) items.push(labelled('Scope', this.standardsExtractor.stringify(scope)));
    if (example) items.push(this.commitExample(example));

    const known = ['format', 'scope', 'example'];
    if (Array.isArray(types)) known.push('types');
    this.appendGenericStandardItems(items, git, new Set(known));
    return items;
  }

  /**
   * @standards.diagrams as guidelines with an example (GitHub, Antigravity).
   */
  protected diagramGuideItems(diagrams: Record<string, Value>): string[] {
    const items: string[] = [];
    const { format, types, example } = diagrams;
    if (format) {
      items.push(
        `Always use **${this.valueToString(format)}** syntax for diagrams in documentation`
      );
    }
    if (Array.isArray(types)) {
      items.push(labelled('Supported diagram types', joinValues([...types.map(String), 'etc.'])));
    }

    const known = ['format', 'example'];
    if (Array.isArray(types)) known.push('types');
    this.appendGenericStandardItems(items, diagrams, new Set(known));
    items.push(
      'Wrap diagrams in markdown code blocks with `mermaid` language identifier',
      `Example:\n${this.valueToString(example ?? DEFAULT_DIAGRAM_EXAMPLE)}`
    );
    return items;
  }

  /**
   * @standards.diagrams as `Label: value` items.
   */
  protected diagramFieldItems(diagrams: Record<string, Value>): string[] {
    const items: string[] = [];
    const { format, types } = diagrams;
    if (format) items.push(`Use ${this.valueToString(format)} for diagrams`);
    if (Array.isArray(types)) items.push(labelled('Types', joinValues(types.map(String))));

    const known = ['format'];
    if (Array.isArray(types)) known.push('types');
    this.appendGenericStandardItems(items, diagrams, new Set(known));
    return items;
  }

  /**
   * @standards.documentation items. `defaults` are the texts of the three
   * flags: verifyBefore, verifyAfter and codeExamples.
   */
  protected documentationItems(
    documentation: Record<string, Value>,
    defaults: readonly [string, string, string]
  ): string[] {
    const keys = ['verifyBefore', 'verifyAfter', 'codeExamples'];
    const items = keys
      .map((key, index) => this.documentationItem(documentation[key], defaults[index]!))
      .filter((item): item is string => Boolean(item));
    this.appendGenericStandardItems(items, documentation, new Set(keys));
    return items;
  }

  /**
   * The code standards section: the free text, then a list of every key.
   */
  protected codeStandardsBody(
    ast: Program,
    standards: BlockContent,
    renderer: ConventionRenderer
  ): string {
    const items = this.standardsExtractor
      .codeSectionEntries(standards)
      .flatMap((entry) => entry.items);
    const list = items.length > 0 ? renderer.renderList(items) : '';
    return [this.standardsText(ast), list].filter(Boolean).join('\n\n');
  }

  /**
   * The project description: @identity, or else the text of a @context that
   * only describes the project. Ready to be rendered.
   */
  protected projectMarkdown(ast: Program): string | null {
    const identity = this.findBlock(ast, 'identity');
    let text = '';
    if (identity) {
      text = this.extractText(identity.content);
    } else {
      const context = this.findBlock(ast, 'context');
      const contextTitle = resolveSourceSectionTitle(ast, 'context');
      const projectTitle = resolveSourceSectionTitle(ast, 'project');
      if (!contextTitle && context && (context.content.type === 'MixedContent' || projectTitle)) {
        text = this.extractText(context.content);
      }
    }

    if (!text) return null;
    // Normalize for Prettier compatibility (blank lines before lists, etc.)
    return this.normalizeMarkdownForPrettier(trimOutsideCodeFences(text));
  }

  /**
   * The @knowledge text that commands() and postWork() did not render.
   */
  protected knowledgeRemainder(ast: Program): string | null {
    const knowledge = this.findBlock(ast, 'knowledge');
    if (!knowledge) return null;

    let remaining = this.extractText(knowledge.content);
    for (const header of ['## Development Commands', '## Post-Work Verification']) {
      const found = this.findKnowledgeSection(remaining, header);
      if (!found || !(found.hasBlock || found.isEmpty)) continue;
      const before = remaining.substring(0, found.start);
      const after = remaining.substring(found.end);
      remaining = after ? before + after : before.trimEnd();
    }

    remaining = trimText(remaining);
    return remaining ? this.stripAllIndent(remaining) : null;
  }

  /**
   * Convert a camelCase/kebab-case key into a human-readable label.
   */
  protected humanizeLabel(value: string): string {
    return value
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  /**
   * The text from a header to the end of the first backtick code block behind it. A block
   * in a list takes the rest of the list with it, which would not be a list on
   * its own. A header or a fence inside a code block is code.
   */
  protected extractSectionWithCodeBlock(text: string, header: string): string | null {
    const sourceLines = text.split('\n');
    const track = createLineTracker(sourceLines);
    const lines = sourceLines.map((line, index) => ({ line, ...track(line, index) }));
    const first = lines.findIndex(
      (entry) => entry.kind === 'text' && this.isSectionHeader(entry.line, header)
    );
    if (first === -1) return null;
    const open = lines.findIndex(
      (entry, index) => index > first && entry.kind === 'open' && entry.line.includes('```')
    );
    if (open === -1) return null;
    const close = lines.findIndex((entry, index) => index > open && entry.kind === 'close');
    if (close === -1) return null;

    const last = lines[open]?.content === undefined ? close : this.lastLineOfList(lines, close);
    const offsetOf = (end: number): number =>
      lines.slice(0, end).reduce((length, entry) => length + entry.line.length + 1, 0);
    return text.substring(
      offsetOf(first),
      offsetOf(last) + (lines[last]?.line.trimEnd().length ?? 0)
    );
  }

  /** A `### ` header, a longer title or a header in a sentence is another one. */
  private isSectionHeader(line: string, header: string): boolean {
    return line.trim() === header;
  }

  /** The last line of the list which holds the line at `from`. */
  private lastLineOfList(
    lines: readonly { line: string; kind: FenceLine }[],
    from: number
  ): number {
    let last = from;
    let afterBlank = false;
    for (const [index, { line, kind }] of lines.entries()) {
      if (index <= from) continue;
      if (!line.trim()) {
        afterBlank = true;
        continue;
      }
      if (!this.goesOnList(line, kind, afterBlank)) break;
      last = index;
      afterBlank = false;
    }
    return last;
  }

  /** Whether a line below a list item still belongs to the list. */
  private goesOnList(line: string, kind: FenceLine, afterBlank: boolean): boolean {
    if (kind === 'code' || kind === 'close' || isListLine(line) || indentOf(line) > 0) return true;
    // Text without a blank line above it goes on with the item
    return kind === 'text' && !afterBlank && !/^#{1,6}\s/.test(line);
  }

  /**
   * Where the section of `header` in @knowledge is. It ends at the next `## `
   * header or with the text. A header inside a code block is code.
   */
  private findKnowledgeSection(
    text: string,
    header: string
  ): { start: number; end: number; hasBlock: boolean; isEmpty: boolean } | undefined {
    const lines = text.split('\n');
    const track = createLineTracker(lines);
    let start: number | undefined;
    let hasBlock = false;
    let isEmpty = true;
    let offset = 0;

    for (const [index, line] of lines.entries()) {
      const { kind, content } = track(line, index);
      // A heading of this level is not part of a list item or of indented code
      const isHeading = kind === 'text' && content === undefined && indentWidth(line) < 4;
      if (start === undefined) {
        if (isHeading && this.isSectionHeader(line, header)) start = offset;
      } else if (isHeading && line.trimStart().startsWith('## ')) {
        break;
      } else {
        hasBlock ||= kind === 'close';
        isEmpty &&= !line.trim();
      }
      offset += line.length + 1;
    }

    if (start === undefined) return undefined;
    return { start, end: Math.min(offset, text.length), hasBlock, isEmpty };
  }

  /**
   * The section of `header` in @knowledge, which is rendered on its own when it
   * holds a code block. Otherwise it is null and the other text keeps it.
   */
  protected knowledgeSection(text: string, header: string): string | null {
    const found = this.findKnowledgeSection(text, header);
    if (!found?.hasBlock) return null;
    return text.substring(found.start, found.end).trimEnd();
  }

  /**
   * Format a section and drop its header. The header stays in while it is
   * formatted, so indented code right below it has a margin to be measured from.
   */
  protected sectionBody(section: string, header: string, format: (text: string) => string): string {
    return trimBlankLines(format(section).replace(header, ''));
  }

  /**
   * Indented code needs a blank line below the text which introduces it. So does a
   * marker alone on its line, or it would underline the text as a heading.
   */
  protected introduce(intro: string, content: string): string {
    const [first = ''] = content.split('\n', 1);
    return `${intro}${indentWidth(first) >= 4 || first === '-' ? '\n\n' : '\n'}${content}`;
  }

  /**
   * Smallest indentation of the non-empty lines in columns. Code fence markers count,
   * lines inside a fence do not, so content that is mostly code still works.
   */
  private commonIndent(lines: string[]): number {
    let minIndent = Infinity;
    const track = createFenceTracker(lines);
    for (const [index, line] of lines.entries()) {
      if (track(line, index) === 'code' || line.trim().length === 0) continue;
      minIndent = Math.min(minIndent, indentWidth(line));
    }
    return minIndent === Infinity ? 0 : minIndent;
  }

  /**
   * Normalize markdown content to match Prettier formatting.
   * - Strips common leading indentation from lines
   * - Trims trailing whitespace from lines
   * - Normalizes markdown table formatting
   * - Adds blank lines before lists when preceded by text
   * - Adds blank lines before code blocks when preceded by text
   * - Escapes markdown special characters in paths
   *
   * The result must keep the meaning of the input: table cells, code spans
   * and list nesting (including tight lists) are never changed.
   *
   * With `verbatimMarkdown` (`formatting.postFormat: false`) only the common
   * indentation is removed and the text stays as written.
   */
  protected normalizeMarkdownForPrettier(content: string): string {
    const sourceLines = content.split('\n');
    const minIndent = this.commonIndent(sourceLines);
    if (this.verbatimMarkdown) return outdentLines(sourceLines, minIndent).join('\n');
    const indented = this.indentedCodeLines(sourceLines, minIndent);
    const lines = this.escapeOutsideIndentedCode(
      sourceLines,
      indented,
      escapePairsOutsideCodeSpans,
      minIndent
    );

    // Process lines without the common indentation
    const result: string[] = [];
    const unindented = this.unindentedLines(lines, minIndent);
    const track = createFenceTracker(lines);
    let tableLines: string[] = [];
    // True while the current block belongs to a list (items, continuation
    // lines, nested content). No blank lines go in there, so tight lists
    // stay tight.
    let inList = false;
    let fenceIndent = 0;
    // A list indented by four columns or more would be code, so it moves to the margin
    let listIndent = 0;
    let fenceColumn = 0;
    const outdent = (text: string): string => removeTextColumns(text, listIndent);

    const flushTable = (): void => {
      if (tableLines.length === 0) return;
      result.push(...this.formatMarkdownTable(tableLines));
      tableLines = [];
    };

    for (const [index, unindentedLine] of unindented.entries()) {
      // Indented code is only unindented too
      if (indented.has(index)) {
        flushTable();
        inList = false;
        listIndent = 0;
        result.push(unindentedLine);
        continue;
      }

      // Fenced code, markers included, is only unindented
      const kind = track(String(lines[index]), index);
      if (kind !== 'text') {
        flushTable();
        // Add blank line before code block if previous line is non-empty text
        if (kind === 'open') {
          fenceColumn = fenceColumnOf(unindentedLine);
          const above = { inList, listIndent };
          ({ inList, listIndent, fenceIndent } = this.openFence(result, unindentedLine, above));
        }
        // Only one of the two indents is set
        const count = fenceIndent + listIndent;
        result.push(removeFencedColumns(unindentedLine, count, fenceColumn, kind === 'code'));
        continue;
      }

      // Check for blank line after headers BEFORE table detection
      const prevLine = result.length > 0 ? result[result.length - 1] : '';
      const isHeader = prevLine?.trimStart().startsWith('#');

      // Add blank line after header if content follows
      if (isHeader && unindentedLine.trim()) {
        result.push('');
      }

      // Detect table rows (lines starting with |)
      if (unindentedLine.trimStart().startsWith('|') && unindentedLine.trimEnd().endsWith('|')) {
        tableLines.push(outdent(unindentedLine));
        continue;
      }
      flushTable();

      const trimmedStart = unindentedLine.trimStart();
      const isListItem = /^[-*+]\s/.test(trimmedStart) || /^\d+[.)]\s/.test(trimmedStart);
      const prevIsBlank = !prevLine?.trim();

      if (!trimmedStart) {
        result.push(unindentedLine);
        continue;
      }

      // A heading, or a paragraph at column 0 after a blank line, ends the list
      const isHeading = /^#{1,6}(\s|$)/.test(trimmedStart);
      const isBelowList = indentWidth(unindentedLine) < Math.max(listIndent, 1);
      if (isBelowList && (isHeading || (!isListItem && prevIsBlank))) {
        inList = false;
        listIndent = 0;
      } else if (isBelowList && isListItem) {
        // Items below a shallower item are nested in it, not in the first one
        listIndent = indentWidth(unindentedLine);
      }

      // Add a blank line before a list that follows a paragraph. Inside a
      // list nothing is added, so items, continuation lines and nested
      // content keep their tight layout.
      if (isListItem && !inList && prevLine && !prevIsBlank && !isHeader) {
        result.push('');
      }
      if (isListItem && !inList && indentWidth(unindentedLine) >= 4) {
        listIndent = indentWidth(unindentedLine);
      }
      if (isListItem) inList = true;

      // A fence without a closer would open a block at the margin
      result.push(fenceMarker(unindentedLine) ? unindentedLine : outdent(unindentedLine));
    }

    // Handle table at end of content
    flushTable();

    return result.join('\n');
  }

  /**
   * Put the blank line in front of a fence and tell where the fence belongs.
   * `above` is the list above it with its margin, if there is one.
   */
  private openFence(
    result: string[],
    line: string,
    above: { inList: boolean; listIndent: number }
  ): { inList: boolean; listIndent: number; fenceIndent: number } {
    const prevLine = result.at(-1) ?? '';
    // An indented fence inside a list belongs to the item, a fence at
    // column 0 ends the list
    const opensItem = isListLine(line);
    const fenceInList = above.inList && (opensItem || /^\s/.test(line));
    if (prevLine.trim() && !prevLine.startsWith('#') && !fenceInList) result.push('');
    const indent = indentWidth(line);
    if (opensItem) {
      // As for items without a fence: only a list which would be code moves, and the
      // items below a shallower item are nested in it
      const start = indent >= 4 ? indent : 0;
      const listIndent = above.inList ? Math.min(above.listIndent, indent) : start;
      return { inList: true, listIndent, fenceIndent: 0 };
    }
    if (fenceInList) return { ...above, fenceIndent: 0 };
    // A fence outside a list loses its indentation, or `trim` would break it
    return { inList: false, listIndent: 0, fenceIndent: indent };
  }

  /** The lines without the common indentation and the white space at their end. */
  private unindentedLines(lines: string[], minIndent: number): string[] {
    return outdentLines(
      lines.map((line) => line.trimEnd()),
      minIndent
    );
  }

  /** The indexes of the lines of indented code, below the margin of the text. */
  private indentedCodeLines(lines: string[], minIndent: number): Set<number> {
    const sourceLines = this.unindentedLines(lines, minIndent);
    const clean = createIndentCleaner(sourceLines);
    const found = new Set<number>();
    sourceLines.forEach((line, index) => {
      if (clean(line, index).indented) found.add(index);
    });
    return found;
  }

  /** Escape the text between the lines of indented code, which stay as written. */
  private escapeOutsideIndentedCode(
    lines: string[],
    indented: ReadonlySet<number>,
    escape: (text: string) => string,
    baseIndent = 0
  ): string[] {
    // No spread here, a long text has more lines than a call can have arguments
    const chunks: string[][] = [];
    let start = 0;
    for (const [index, line] of lines.entries()) {
      if (!indented.has(index)) continue;
      chunks.push(mapParagraphs(lines.slice(start, index), escape, baseIndent), [line]);
      start = index + 1;
    }
    chunks.push(mapParagraphs(lines.slice(start), escape, baseIndent));
    return chunks.flat();
  }

  /**
   * Strip uneven indentation from markdown content.
   * Used for AGENTS.md where content from multiple sources has inconsistent indentation.
   * Preserves the nesting of lists and the indentation inside code blocks.
   *
   * With `verbatimMarkdown` only the common indentation is removed.
   */
  protected stripAllIndent(content: string): string {
    const sourceLines = content.split('\n');
    if (this.verbatimMarkdown) {
      return outdentLines(sourceLines, this.commonIndent(sourceLines)).join('\n');
    }
    const result: string[] = [];
    const indented = new Set<number>();
    const clean = createIndentCleaner(sourceLines);
    let wasInList = false;

    // Indented text outside a list loses its indentation, so it is not code. The text is
    // escaped after that, and only indented code is left as code.
    for (const [index, source] of sourceLines.entries()) {
      const { kind, text, inList, ...line } = clean(source, index);
      // A list after text and a code block outside a list need a blank line
      const startsList = kind !== 'code' && !wasInList && isListLine(text);
      const startsCode = kind === 'open' && !inList;
      if ((startsList || startsCode) && result.at(-1)?.trim()) result.push('');
      if (line.indented) indented.add(result.length);
      result.push(text);
      wasInList = inList;
    }

    return this.escapeOutsideIndentedCode(result, indented, escapeOutsideCodeSpans).join('\n');
  }

  /**
   * Format a markdown table to match Prettier output.
   * Prettier removes trailing whitespace from cells. Only a real table (a
   * header row followed by a delimiter row) is touched; anything else is
   * kept as written. The table keeps its indentation, so a table inside a
   * list item stays there.
   */
  private formatMarkdownTable(tableLines: string[]): string[] {
    if (tableLines.length === 0) return [];

    const indent = /^\s*/.exec(tableLines[0] ?? '')?.[0] ?? '';
    const rows = tableLines.map((line) => this.splitTableRow(line.trim()));
    const colCount = rows[0]?.length ?? 0;
    const delimiter = rows[1];
    const isDelimiterRow =
      delimiter?.length === colCount && delimiter.every((cell) => /^:?-+:?$/.test(cell));
    if (!isDelimiterRow || rows.some((row) => row.length !== colCount)) {
      return tableLines;
    }

    // Calculate column widths (minimum width for content)
    const colWidths: number[] = new Array(colCount).fill(0);
    rows.forEach((row, rowIndex) => {
      row.forEach((cell, i) => {
        // The delimiter row needs at least 3 characters (---)
        const width = rowIndex === 1 ? 3 : cell.length;
        colWidths[i] = Math.max(colWidths[i] ?? 0, width);
      });
    });

    // Rebuild table with proper formatting
    return rows.map((row, rowIndex) => {
      const cells = row.map((cell, colIndex) => {
        const width = colWidths[colIndex] ?? 0;
        if (rowIndex === 1) return this.formatDelimiterCell(cell, width);
        return cell.padEnd(width);
      });
      return indent + '| ' + cells.join(' | ') + ' |';
    });
  }

  /**
   * Split a table row into trimmed cells. A pipe escaped with a backslash
   * (also inside a code span, as GFM requires) does not split cells.
   */
  private splitTableRow(row: string): string[] {
    const cells: string[] = [];
    let current = '';
    for (let i = 0; i < row.length; i++) {
      const char = row[i];
      if (char === '\\' && i + 1 < row.length) {
        current += char + row[i + 1];
        i++;
        continue;
      }
      if (char === '|') {
        cells.push(current);
        current = '';
        continue;
      }
      current += char;
    }
    cells.push(current);
    // Drop the empty parts before the leading and after the trailing pipe
    return cells.slice(1, -1).map((cell) => cell.trim());
  }

  private formatDelimiterCell(cell: string, width: number): string {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    const dashes = Math.max(1, width - (left ? 1 : 0) - (right ? 1 : 0));
    return (left ? ':' : '') + '-'.repeat(dashes) + (right ? ':' : '');
  }

  /**
   * Shift all ATX headings by the same amount so the shallowest heading lands
   * at targetLevel. Levels clamp to h1-h6 and code blocks, fenced or indented, are ignored.
   */
  protected shiftHeadingsToMinLevel(text: string, targetLevel: number): string {
    const headingPattern = /^(\s*)(#{1,6}) /;
    let minLevel = Infinity;
    this.mapHeadingsOutsideCodeFences(text, (line) => {
      const match = headingPattern.exec(line);
      if (match?.[2]) minLevel = Math.min(minLevel, match[2].length);
      return line;
    });
    if (minLevel === Infinity) return text;
    const delta = targetLevel - minLevel;
    if (delta === 0) return text;
    return this.mapHeadingsOutsideCodeFences(text, (line) => {
      return line.replace(headingPattern, (_match, indent: string, hashes: string) => {
        const level = Math.max(1, Math.min(6, hashes.length + delta));
        return `${indent}${'#'.repeat(level)} `;
      });
    });
  }

  private mapHeadingsOutsideCodeFences(text: string, mapLine: (line: string) => string): string {
    const lines = text.split('\n');
    const clean = createIndentCleaner(lines);
    return lines
      .map((line, index) => {
        const { kind, indented } = clean(line, index);
        return kind === 'text' && !indented ? mapLine(line) : line;
      })
      .join('\n');
  }

  /**
   * Shift @context headings so none of them reaches the formatter's own h1
   * and h2 levels. All headings move by the same amount, so their relative
   * levels stay as written. Text that already starts at h3 or deeper is
   * kept as is.
   */
  protected shiftContextHeadings(text: string): string {
    const levels: number[] = [];
    this.mapHeadingsOutsideCodeFences(text, (line) => {
      const match = /^(\s*)(#{1,6}) /.exec(line);
      if (match?.[2]) levels.push(match[2].length);
      return line;
    });
    if (levels.length === 0 || Math.min(...levels) >= 3) return text;
    return this.shiftHeadingsToMinLevel(text, 3);
  }

  /**
   * Remove the common indentation of all lines and trim the text. The first
   * line counts too, so the indentation below it is kept.
   */
  protected dedent(text: string): string {
    return dedentText(text);
  }

  /**
   * Normalize a user-provided output directory (from `@use ... into "<path>"`
   * or `skillTargets` config) to a safe forward-slash relative path. Rejects
   * `..`, `.` and leading slashes so the result can be appended to a target's
   * dot-directory without escaping it.
   */
  protected normalizeOutputDir(dir: string): string {
    let normalized = dir.replace(/\\/g, '/');
    // Strip leading slashes (avoid regex for CodeQL ReDoS false positive)
    while (normalized.startsWith('/')) {
      normalized = normalized.slice(1);
    }
    // Strip trailing slashes
    while (normalized.endsWith('/') && normalized.length > 0) {
      normalized = normalized.slice(0, -1);
    }
    return normalized
      .split('/')
      .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
      .join('/');
  }

  /**
   * Return true when the target configuration allows emitting the given skill.
   */
  protected shouldIncludeSkill(name: string, options?: FormatOptions): boolean {
    return isSkillIncluded(name, options);
  }

  /**
   * Resolve the directory for a generated skill, respecting per-target skill
   * base overrides while preserving existing `@use ... into` behavior.
   */
  protected resolveSkillDir(
    defaultSkillBasePath: string,
    skillName: string,
    outputDir?: string,
    options?: FormatOptions
  ): string {
    const configuredBaseDir = options?.targetConfig?.skillBaseDir;
    const skillBasePath = configuredBaseDir
      ? this.normalizeOutputDir(configuredBaseDir)
      : defaultSkillBasePath;

    if (!outputDir) {
      return `${skillBasePath}/${skillName}`;
    }

    const normalizedOutputDir = this.normalizeOutputDir(outputDir);
    if (!normalizedOutputDir) {
      return `${skillBasePath}/${skillName}`;
    }

    if (!configuredBaseDir) {
      const targetRoot = defaultSkillBasePath.replace(/(?:^|\/)skills$/, '');
      return targetRoot ? `${targetRoot}/${normalizedOutputDir}` : normalizedOutputDir;
    }

    const outputSegments = normalizedOutputDir.split('/').filter((segment) => segment.length > 0);
    const relativeOutputDir =
      outputSegments[0] === 'skills' ? outputSegments.slice(1).join('/') : outputSegments.join('/');

    return relativeOutputDir
      ? `${skillBasePath}/${relativeOutputDir}`
      : `${skillBasePath}/${skillName}`;
  }

  /**
   * Normalize a resource path to a safe, portable relative path.
   */
  protected normalizeResourcePath(relativePath: string): string | null {
    const portablePath = relativePath.replace(/\\/g, '/');
    if (portablePath.startsWith('/')) return null;

    const sourceSegments = portablePath.split('/');
    if (sourceSegments.some((segment) => segment === '..')) return null;

    const normalized = posix.normalize(portablePath);
    if (normalized === '.' || normalized.startsWith('../')) return null;

    const normalizedSegments = normalized.split('/');
    if (normalizedSegments.some((segment) => !isPortablePathSegment(segment))) return null;

    return normalized;
  }

  /**
   * Filter resource files to only include safe canonical paths.
   */
  protected sanitizeResourceFiles(
    resources:
      | Array<{
          relativePath: string;
          content: string;
          executable?: boolean;
          modeAdvisory?: boolean;
        }>
      | undefined,
    targetDir: string
  ): FormatterOutput[] {
    if (!resources || resources.length === 0) return [];

    const outputs = new Map<string, FormatterOutput>();
    for (const resource of resources) {
      const relativePath = this.normalizeResourcePath(resource.relativePath);
      if (!relativePath) continue;

      const outputPath = `${targetDir}/${relativePath}`;
      if (outputs.has(outputPath)) continue;

      outputs.set(outputPath, {
        path: outputPath,
        content: resource.content,
        mode: resource.executable === undefined ? undefined : resource.executable ? 0o755 : 0o644,
        ...(resource.modeAdvisory ? { modeAdvisory: true } : {}),
      });
    }

    return [...outputs.values()];
  }

  /**
   * Extract example entries from a properties object.
   * Shared iteration logic used by both extractExamples and extractSkillExamples.
   */
  private extractExamplesFromProps(props: Record<string, Value>): SkillExample[] {
    const examples: SkillExample[] = [];

    for (const [name, value] of Object.entries(props)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;

      const obj = value as Record<string, Value>;
      const input = this.valueToString(obj['input'] ?? null);
      const output = this.valueToString(obj['output'] ?? null);

      if (!input.trim() || !output.trim()) continue;

      const description = obj['description'] ? this.descriptionText(obj['description']) : undefined;
      examples.push({ name, input, output, description });
    }

    return examples;
  }

  /**
   * Extract examples from the @examples block.
   * Returns an array of example definitions with name, input, output, and optional description.
   */
  protected extractExamples(ast: Program): SkillExample[] {
    const block = this.findBlock(ast, 'examples');
    if (!block) return [];

    return this.extractExamplesFromProps(this.getProps(block.content));
  }

  /**
   * Extract examples from a skill's nested examples property.
   * Returns the same shape as extractExamples.
   */
  protected extractSkillExamples(skillProps: Record<string, Value>): SkillExample[] {
    const examplesValue = skillProps['examples'];
    if (!examplesValue || typeof examplesValue !== 'object' || Array.isArray(examplesValue))
      return [];

    return this.extractExamplesFromProps(examplesValue as Record<string, Value>);
  }

  /**
   * Render an examples section from the @examples block.
   * Shared rendering logic used by Claude, GitHub, and MarkdownInstructionFormatter.
   *
   * @param sectionName - Custom section heading name (default: 'Examples')
   */
  protected renderExamplesSection(
    ast: Program,
    renderer: ConventionRenderer,
    sectionName = 'Examples'
  ): string | null {
    const examples = this.extractExamples(ast);
    if (examples.length === 0) return null;

    const parts = examples.flatMap((example) => this.renderExampleEntry(example));

    const content = parts.join('\n');
    return renderer.renderSection(sectionName, content) + '\n';
  }

  private renderExampleEntry(example: SkillExample): string[] {
    const lines = [`### Example: ${example.name}`];
    if (example.description) {
      lines.push('', example.description.replace(/[\r\n]+/g, ' ').trim());
    }
    lines.push(
      '',
      '**Input:**',
      '',
      this.renderCodeFence(trimRawText(example.input)),
      '',
      '**Output:**',
      '',
      this.renderCodeFence(trimRawText(example.output))
    );
    return lines;
  }

  /**
   * Add the examples of a skill to the end of the body of its skill file. A SKILL.md which
   * is its own source is read back with the examples, so they must not be added again:
   * copies at the end are replaced by one, and a section elsewhere in the body stays.
   */
  protected withSkillExamples(body: string, examples: SkillExample[] | undefined): string {
    if (!examples?.length) return body;

    // An older version could lose the indentation of an example when it read its file back
    const flat = (text: string): string => trimRawText(text).replace(/^[ \t]+/gm, '');
    const unindented = examples.map((item) => ({
      ...item,
      input: flat(item.input),
      output: flat(item.output),
    }));
    const section = this.renderSkillExamples(examples);
    const copies = [section, this.renderSkillExamples(unindented)];
    let own = this.withoutTrailingCopies(body, copies);
    if (own === undefined) {
      own = body.trimEnd();
      if (this.hasSection(own, section)) return own;
    }
    return own ? `${own}\n\n${section}` : section;
  }

  private renderSkillExamples(examples: SkillExample[]): string {
    const entries = examples.map((example) => this.renderExampleEntry(example).join('\n'));
    return ['## Examples', ...entries].join('\n\n');
  }

  /** A body without the copies of the examples at its end, or nothing when it has none. */
  private withoutTrailingCopies(body: string, sections: string[]): string | undefined {
    const copies = sections.flatMap((copy) => [copy, this.normalizeMarkdownForPrettier(copy)]);
    return stripTrailingBlocks(body.replaceAll('\r\n', '\n').trimEnd(), copies);
  }

  /**
   * Whether a body has a section. The match is loose outside of code blocks, because the
   * file which is read back went through Prettier.
   */
  private hasSection(body: string, section: string): boolean {
    const found = comparableBlocks(body);
    const wanted = comparableBlocks(section);
    return found.some((_, start) =>
      wanted.every((block, offset) => found[start + offset] === block)
    );
  }

  /** Base path for skills, or null if formatter has no skill support. */
  getSkillBasePath(): string | null {
    return null;
  }

  /** Skill file name, or null if formatter has no skill support. */
  getSkillFileName(): string | null {
    return null;
  }

  /**
   * Dot directory of the target, by default the parent of a `<dir>/skills`
   * skill base path, or null when there is none.
   */
  getDotDir(): string | null {
    const skillBasePath = this.getSkillBasePath();
    if (!skillBasePath?.endsWith('/skills')) return null;
    return skillBasePath.slice(0, -'/skills'.length);
  }

  /**
   * How this formatter handles skill references.
   * - 'directory': emit as separate files in references/ subdirectory
   * - 'inline': append as sections in the main output file
   * - 'none': references not supported
   */
  referencesMode(): 'directory' | 'inline' | 'none' {
    return 'none';
  }

  /**
   * Default pass-through for injected skill content. Formatters whose target
   * tools restrict skill frontmatter (e.g. Factory AI) override this hook to
   * filter unsupported fields before the compiler writes the file.
   */
  transformInjectedSkillContent(content: string): string {
    return content;
  }

  /**
   * Generate a provenance comment for a reference file.
   */
  protected referenceProvenance(sourcePath: string): string {
    return referenceProvenance(sourcePath);
  }

  /**
   * Check if a name is safe for use in file paths.
   * Rejects path traversal sequences and path separators.
   */
  protected isSafeName(name: string): boolean {
    return isSafeFileName(name);
  }

  /**
   * Check if a skill name is safe for use in file paths.
   */
  protected isSafeSkillName(name: string): boolean {
    return this.isSafeName(name);
  }

  /**
   * Check if an agent name is safe for use in file paths.
   */
  protected isSafeAgentName(name: string): boolean {
    return this.isSafeName(name);
  }

  /**
   * Map all agent names consistently for a target's native files.
   */
  protected getNativeAgentNameMap(ast: Program): ReadonlyMap<string, string> {
    const agentsBlock = this.findBlock(ast, 'agents');
    return createNativeAgentNameMap(
      agentsBlock ? Object.keys(this.getProps(agentsBlock.content)) : []
    );
  }

  /**
   * Return the deterministic native identifier for one agent.
   */
  protected getNativeAgentName(ast: Program, name: string): string {
    const nameMap = this.getNativeAgentNameMap(ast);
    const mappedName = nameMap.get(name);
    if (mappedName !== undefined) return mappedName;

    const baseName = toNativeAgentName(name);
    const usedNames = new Set(nameMap.values());
    let nativeName = baseName;
    let suffix = 2;
    while (usedNames.has(nativeName)) {
      nativeName = `${baseName}-${suffix}`;
      suffix += 1;
    }
    return nativeName;
  }

  /**
   * Serialize a string as a YAML scalar, quoting only when required.
   */
  protected yamlString(value: string): string {
    const needsQuoting =
      value === '' ||
      value.trim() !== value ||
      /\p{Cc}/u.test(value) ||
      // PyYAML fails on a plain `=` or `<<`
      /^(?:=|<<)$/.test(value) ||
      /^[,:[\]{}#&*!|>'"%@`?+-]/.test(value) ||
      value.includes("'") ||
      value.includes('"') ||
      value.includes(':') ||
      value.includes(' #') ||
      /^(?:~|null|true|false|yes|no|on|off|y|n|\._*)$/i.test(value) ||
      /^\.(?:inf|nan)$/i.test(value) ||
      /^[-+]?(?:\d|\.\d)/.test(value) ||
      value === '---' ||
      value === '...' ||
      // YAML 1.1 takes values such as `e1` and `._5` for another type
      this.yamlPlain(value) !== value;

    if (!needsQuoting) {
      return value;
    }

    if (/\p{Cc}/u.test(value) || value.includes("'")) {
      return this.yamlDoubleQuoted(value);
    }
    return `'${value}'`;
  }

  /** A single quoted YAML scalar, double quoted when it needs an escape. */
  protected yamlSingleQuoted(value: string): string {
    return /['\p{Cc}]/u.test(value) ? this.yamlDoubleQuoted(value) : `'${value}'`;
  }

  /** A double quoted YAML scalar. JSON leaves some characters raw that YAML rejects. */
  protected yamlDoubleQuoted(value: string): string {
    return yamlDoubleQuotedScalar(value);
  }

  /** `written` when it reads back as `value`, else `value` double quoted. */
  protected yamlKeptIfExact(written: string, value: string): string {
    return yamlScalarKeptIfExact(written, value);
  }

  /** Unquoted, or double quoted when it does not read back as written. */
  protected yamlPlain(value: string): string {
    return this.yamlKeptIfExact(value, value);
  }

  /** Single quoted, or double quoted for an apostrophe, escaped only when needed. */
  protected yamlPreferredQuoted(value: string): string {
    const quote = value.includes("'") ? '"' : "'";
    return this.yamlKeptIfExact(`${quote}${value}${quote}`, value);
  }

  /**
   * Remove top-level keys (with their nested lines) from raw SKILL.md
   * frontmatter. Used for PromptScript-only keys such as `params`, which are
   * resolved at compile time and mean nothing to the target tool.
   */
  protected removeRawFrontmatterKeys(rawFrontmatter: string, keys: ReadonlySet<string>): string {
    const lines = rawFrontmatter.split('\n');
    const kept: string[] = [];
    let skipping = false;
    for (const line of lines) {
      const isTopLevel = line.length > 0 && !/^[ \t]/.test(line);
      if (skipping && !isTopLevel) continue;
      skipping = false;
      if (isTopLevel) {
        const separator = line.indexOf(':');
        const key = separator > 0 ? this.unquoteYamlKey(line.slice(0, separator).trim()) : '';
        if (keys.has(key)) {
          skipping = true;
          continue;
        }
      }
      kept.push(line);
    }
    return kept.join('\n');
  }

  private unquoteYamlKey(key: string): string {
    const quote = key[0];
    if ((quote === "'" || quote === '"') && key.length > 1 && key.endsWith(quote)) {
      return key.slice(1, -1);
    }
    return key;
  }

  /**
   * Preserve raw skill frontmatter while supplying mandatory skill fields.
   */
  protected mergeRequiredSkillFrontmatter(
    rawFrontmatter: string,
    name: string,
    description: string
  ): string {
    const hasTopLevelKey = (key: string): boolean =>
      rawFrontmatter.split(/\r?\n/).some((line) => {
        if (/^[ \t]/.test(line)) return false;
        const separatorIndex = line.indexOf(':');
        if (separatorIndex < 0) return false;
        const rawKey = line
          .slice(0, separatorIndex)
          .trim()
          .replace(/^\uFEFF/, '');
        return rawKey === key || rawKey === `'${key}'` || rawKey === `"${key}"`;
      });

    const generatedFields: string[] = [];
    if (!hasTopLevelKey('name')) {
      generatedFields.push(`name: ${this.yamlString(name)}`);
    }
    if (!hasTopLevelKey('description')) {
      generatedFields.push(`description: ${this.yamlString(description)}`);
    }

    return [...generatedFields, rawFrontmatter].filter((entry) => entry.length > 0).join('\n');
  }

  /**
   * Read resolved skill resources from the @skills block.
   */
  protected extractSkillResources(resources: Value | undefined): SkillFileConfig['resources'] {
    if (!Array.isArray(resources)) return undefined;
    return (resources as Array<Record<string, Value>>).map((r) => ({
      relativePath: r['relativePath'] as string,
      content: r['content'] as string,
      executable: typeof r['executable'] === 'boolean' ? r['executable'] : undefined,
      ...(r['modeAdvisory'] === true ? { modeAdvisory: true } : {}),
    }));
  }

  /**
   * Extract skills from the @skills block, skipping unsafe names and skills
   * excluded by the target's skill filter.
   */
  protected extractSkills(ast: Program, options?: FormatOptions): SkillFileConfig[] {
    const skillsBlock = this.findBlock(ast, 'skills');
    if (!skillsBlock) return [];

    const skills: SkillFileConfig[] = [];
    const props = this.getProps(skillsBlock.content);

    for (const [name, value] of Object.entries(props)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (!this.isSafeSkillName(name)) continue;
        if (!this.shouldIncludeSkill(name, options)) continue;
        const obj = value as Record<string, Value>;
        skills.push({
          name,
          description: obj['description'] ? this.descriptionText(obj['description']) : name,
          argumentHint: obj['argumentHint'] ? this.valueToString(obj['argumentHint']) : undefined,
          content: obj['content'] ? this.valueToString(obj['content']) : '',
          resources: this.extractSkillResources(obj['resources']),
          rawFrontmatter: blockFrontmatter(obj['__rawFrontmatter']),
          examples: this.extractSkillExamples(obj),
          outputDir: typeof obj['__outputDir'] === 'string' ? obj['__outputDir'] : undefined,
        });
      }
    }

    return skills;
  }

  /**
   * Render a skill file at the target's skill base path.
   * Returns null when the target declares no skill support.
   */
  protected generateSkillFile(
    config: SkillFileConfig,
    options?: FormatOptions
  ): FormatterOutput | null {
    const skillBasePath = this.getSkillBasePath();
    const skillFileName = this.getSkillFileName();
    if (!skillBasePath || !skillFileName) return null;

    const lines: string[] = [];

    // YAML frontmatter
    lines.push('---');
    if (config.rawFrontmatter) {
      lines.push(
        this.mergeRequiredSkillFrontmatter(config.rawFrontmatter, config.name, config.description)
      );
    } else {
      lines.push(`name: ${this.yamlString(config.name)}`);
      lines.push(`description: ${this.yamlString(config.description)}`);
      if (config.argumentHint) {
        lines.push(`argument-hint: ${this.yamlString(config.argumentHint)}`);
      }
    }
    lines.push('---');
    lines.push('');

    const body = this.withSkillExamples(
      config.content ? this.dedent(config.content) : '',
      config.examples
    );
    if (body) {
      lines.push(body);
    }

    const skillDirPath = this.resolveSkillDir(
      skillBasePath,
      config.name,
      config.outputDir,
      options
    );
    const resourceFiles = this.sanitizeResourceFiles(config.resources, skillDirPath);

    return {
      path: `${skillDirPath}/${skillFileName}`,
      content: lines.join('\n') + '\n',
      additionalFiles: resourceFiles.length > 0 ? resourceFiles : undefined,
    };
  }

  /**
   * Render content inside a code fence, using a longer fence if the content
   * itself contains triple backticks (prevents code fence injection).
   */
  protected renderCodeFence(content: string, lang = ''): string {
    const longest = (content.match(/`{3,}/g) ?? []).reduce(
      (length, run) => Math.max(length, run.length),
      2
    );
    const fence = '`'.repeat(longest + 1);
    return `${fence}${lang}\n${content}\n${fence}`;
  }
}
