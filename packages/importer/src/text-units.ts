import { indentOf, scanLines } from './markdown-fence.js';
import { splitTypedItems } from './markdown-items.js';

/** A paragraph above a list or a code block. It says what they are, so it stays above them. */
export interface Lead {
  text: string;
  /** The lead line directly above this one. */
  parent?: Lead;
  /** The same for equal lead lines under the same headings. */
  scope: number;
  /** Lines that are lost when nothing below the lead line is left. */
  lines: number;
}

/** A part of a text that is compared on its own, with the key that finds its copies. */
export interface TextUnit {
  text: string;
  /** Not set for a thematic break of a list block, which is never a copy. */
  key?: string;
  lines: number;
  lead?: Lead;
  /** The lead line that this text ends with a list for, when no blank line is between them. */
  opens?: Lead;
  isComment?: boolean;
  /** Keys of the lead lines that come with this unit. */
  covers: string[];
  /**
   * Set for a unit above every paragraph: nothing says what its list or its code is for. Code or
   * indented text before the first list would belong to a list item above it.
   */
  start?: 'beforeLists' | 'list';
}

/** Gives equal scopes one number, so a long lead line is not part of every key. */
export type ScopeIds = (scope: string) => number;

export function createScopeIds(): ScopeIds {
  const ids = new Map<string, number>();
  return (scope) => {
    const id = ids.get(scope) ?? ids.size;
    ids.set(scope, id);
    return id;
  };
}

/** Indentation matters inside a multi-line unit. */
function textKey(text: string): string {
  return text.includes('\n') ? text : text.replaceAll(/\s+/g, ' ');
}

/** The lead lines above the units, each one once. A comment does not need its lead line. */
export function leadsOf(units: Pick<TextUnit, 'lead' | 'isComment'>[]): Set<Lead> {
  const leads = new Set<Lead>();
  for (const unit of units) {
    if (unit.isComment) continue;
    for (let lead = unit.lead; lead && !leads.has(lead); lead = lead.parent) leads.add(lead);
  }
  return leads;
}

/** Writes each lead line once, above the first unit that is left under it. */
export class LeadWriter {
  private readonly needed: Set<Lead>;
  private open?: Lead;

  constructor(units: TextUnit[]) {
    this.needed = leadsOf(units);
  }

  /** The new lead lines above the next unit, the outermost first. */
  above({ lead, opens }: TextUnit): string[] {
    const texts: string[] = [];
    for (let own = lead; own && own !== this.open && this.needed.has(own); own = own.parent) {
      texts.push(own.text);
    }
    this.open = opens ?? lead;
    return texts.reverse();
  }
}

type Kind = 'text' | 'list' | 'code' | 'comment' | 'break' | 'other';

/** A part of a text with the kind that decides about lead lines. */
interface Part {
  kind: Kind;
  text: string;
  /** The text above the first list item or code fence, when both are in one paragraph. */
  leadText?: string;
}

interface Block {
  kind: Kind;
  lines: string[];
  /** The smallest indent outside of code fences. */
  indent: number;
  /** Blank lines above the block. */
  blanks: number;
  /** The last part of the block is indented code, so blank lines below it can belong to it. */
  endsWithCode: boolean;
  /** Lines before the first list item or code fence, when text stands directly above it. */
  leadLines: number;
}

const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/;
const FENCE = /^\s*(?:`{3}|~{3})/;
const TABLE_OR_QUOTE = /^\s*[|>]/;
/** Emphasis may close behind the colon, as in `**Do not:**`. */
const ENDS_WITH_COLON = /[:\uFF1A][*_]*$/;
/** Text with this indent would belong to a list item above it. */
const NESTED_INDENT = 2;
/** Text that is this much deeper than the text around it is code. */
const CODE_INDENT = 4;
const ITEM_START = /^\s*(?:[-*+]|\d{1,9}[.)])\s{1,4}/;

/** One stray space does not nest a list item. */
function continuesText(line: string, indent: number): boolean {
  const deeper = indentOf(line) - indent;
  return deeper > (LIST_ITEM.test(line) ? 1 : 0);
}

function kindOf(lines: string[]): Kind {
  const first = lines[0]!;
  if (LIST_ITEM.test(first)) return 'list';
  if (FENCE.test(first)) return 'code';
  if (first.trimStart().startsWith('<!--') && lines.at(-1)!.trimEnd().endsWith('-->')) {
    return 'comment';
  }
  return TABLE_OR_QUOTE.test(first) || indentOf(first) >= NESTED_INDENT ? 'other' : 'text';
}

/** Whether a block is indented code, on its own or in the list item that starts `above`. */
function isCodeIn(block: Block, above?: Block): boolean {
  const column = ITEM_START.exec(above?.lines[0] ?? '')?.[0].length ?? 0;
  return block.kind !== 'code' && block.indent >= column + CODE_INDENT;
}

function emptyBlock(blanks: number): Block {
  return { kind: 'text', lines: [], indent: Infinity, blanks, leadLines: 0, endsWithCode: false };
}

/** Sets what follows from all lines of a block. */
function classify(block: Block): void {
  block.kind = kindOf(block.lines);
  if (block.kind !== 'text') block.leadLines = 0;
  block.endsWithCode = block.kind === 'other' && isCodeIn(block);
}

/** Split at blank lines, but never inside a code fence. */
function splitBlocks(content: string): Block[] {
  const blocks: Block[] = [];
  const lines = content.split('\n');
  const states = scanLines(lines);
  let blanks = 0;
  for (const [index, line] of lines.entries()) {
    const { inside } = states[index]!;
    if (!inside && line.trim() === '') {
      blanks++;
      continue;
    }
    if (blanks > 0 || blocks.length === 0) {
      blocks.push(emptyBlock(blanks));
    }
    blanks = 0;
    const block = blocks.at(-1)!;
    const isStart = !inside && (LIST_ITEM.test(line) || FENCE.test(line));
    if (isStart && block.leadLines === 0) block.leadLines = block.lines.length;
    if (!inside) block.indent = Math.min(block.indent, indentOf(line));
    block.lines.push(line);
  }
  blocks.forEach(classify);
  return blocks;
}

/** Whether a block belongs to the one above it, with only comments between them. */
function belongsTo(block: Block, above: Block, isDirect: boolean): boolean {
  if (above.kind === 'text' && above.leadLines === 0) return false;
  if (continuesText(block.lines[0]!, above.indent)) return true;
  // Blank lines do not end indented code, but a comment does
  if (isDirect && above.kind === 'other' && above.endsWithCode && isCodeIn(block)) return true;
  // Code below an item is often written without the indent that it needs
  return block.kind === 'code' && (above.kind === 'list' || above.leadLines > 0);
}

/** Blank lines inside indented code are part of it. Everywhere else one is enough. */
function append(part: Block, above: Block): void {
  const isCode = isCodeIn(part, above);
  const blanks = isCode && above.endsWithCode ? part.blanks : 1;
  above.lines.push(...new Array<string>(blanks).fill(''), ...part.lines);
  above.indent = Math.min(above.indent, part.kind === 'comment' ? Infinity : part.indent);
  above.endsWithCode = isCode;
}

/**
 * Join each list item with its code and its other indented text, or it would lose them to another
 * item.
 */
function joinBlocks(blocks: Block[]): Block[] {
  const joined: Block[] = [];
  // The last block that is not a comment
  let owner = -1;
  for (const block of blocks) {
    const above = joined[owner];
    if (above && belongsTo(block, above, owner === joined.length - 1)) {
      for (const part of [...joined.splice(owner + 1), block]) append(part, above);
      continue;
    }
    joined.push(block);
    if (block.kind !== 'comment') owner = joined.length - 1;
  }
  return joined;
}

/** For each part, the next one that is not a comment. */
function partsBelow(parts: Part[]): (Part | undefined)[] {
  const below: (Part | undefined)[] = [];
  let next: Part | undefined;
  for (let index = parts.length - 1; index >= 0; index--) {
    below[index] = next;
    if (parts[index]!.kind !== 'comment') next = parts[index];
  }
  return below;
}

/**
 * Builds the units of one text in their order. The paragraph directly above a list, code, a table
 * or a quote is their lead line. With a colon at its end it also leads another paragraph.
 */
class UnitBuilder {
  private readonly units: TextUnit[] = [];
  private readonly root: number;
  private covers: string[] = [];
  private lead?: Lead;
  /** The lead line above, when it stands directly above the next part. */
  private parent?: Lead;
  private start: TextUnit['start'] = 'beforeLists';

  constructor(
    scope: string,
    private readonly ids: ScopeIds
  ) {
    this.root = ids(scope);
  }

  build(parts: Part[]): TextUnit[] {
    const below = partsBelow(parts);
    for (const [index, part] of parts.entries()) {
      if (part.kind === 'break') {
        this.lead = undefined;
        this.parent = undefined;
        this.units.push({ text: '---', lines: 1, covers: [], start: 'list' });
      } else if (part.kind === 'text') {
        this.addText(part, below[index]);
      } else {
        this.addLed(part);
      }
    }
    return this.units;
  }

  /** A list, code or a comment, which stays under the lead line above it. */
  private addLed({ kind, text }: Part): void {
    const isComment = kind === 'comment';
    const isFree = isComment || kind === 'code' || indentOf(text) >= NESTED_INDENT;
    if (!isFree) this.start &&= 'list';
    this.add(text, { lead: this.lead, start: this.start, isComment });
    if (!isComment) this.parent = undefined;
  }

  private addText({ text, leadText }: Part, next: Part | undefined): void {
    const { parent } = this;
    this.start = undefined;
    this.parent = undefined;
    if (leadText !== undefined) {
      this.lead = this.addLead(leadText, parent, 0);
      this.add(text, { lead: parent, opens: this.lead });
      return;
    }
    const hasColon = ENDS_WITH_COLON.test(text.trimEnd());
    const isLead = next && next.kind !== 'break' && (next.kind !== 'text' || hasColon);
    if (isLead) {
      this.lead = this.addLead(text, parent, text.split('\n').length);
      if (hasColon) this.parent = this.lead;
    } else {
      this.add(text, { lead: parent });
      this.lead = undefined;
    }
  }

  /** A lead line is written with the units below it, and is no unit itself. */
  private addLead(text: string, parent: Lead | undefined, lines: number): Lead {
    const key = this.keyOf(text, parent);
    this.covers.push(key);
    return { text, parent, scope: this.ids(key), lines };
  }

  private add(text: string, unit: Pick<TextUnit, 'lead' | 'opens' | 'start' | 'isComment'>): void {
    const lines = text.split('\n').length;
    this.units.push({
      ...unit,
      text,
      key: this.keyOf(text, unit.lead),
      lines,
      covers: this.covers,
    });
    this.covers = [];
  }

  private keyOf(text: string, lead: Lead | undefined): string {
    return `${lead?.scope ?? this.root}\n${textKey(text)}`;
  }
}

/**
 * The paragraphs of a text, and its lists item by item where blank lines divide them, each with
 * its lead line.
 */
export function splitTextUnits(content: string, scope: string, ids: ScopeIds): TextUnit[] {
  const parts = joinBlocks(splitBlocks(content)).map(({ kind, lines, leadLines }): Part => {
    const text = lines.join('\n');
    return leadLines > 0
      ? { kind, text, leadText: lines.slice(0, leadLines).join('\n') }
      : { kind, text };
  });
  return new UnitBuilder(scope, ids).build(parts);
}

/** `splitTypedItems` indents the lines below a paragraph, and code by four more spaces. */
function startsItemCode(line: string, index: number, lines: string[]): boolean {
  const isIndented = lines[index - 1] === '' && indentOf(line) >= NESTED_INDENT + CODE_INDENT;
  return isIndented || FENCE.test(line);
}

/**
 * The items of a list block, each with its lead line. A list block cannot hold a thematic break,
 * so it only ends the lines above it: the items after it have no lead line.
 */
export function splitItemUnits(content: string, ids: ScopeIds): TextUnit[] {
  const parts = splitTypedItems(content).map((item): Part => {
    if (item === null) return { kind: 'break', text: '' };
    const { text, isBullet } = item;
    if (isBullet) return { kind: 'list', text };
    const lines = text.split('\n');
    const kind = kindOf(lines);
    const code =
      kind === 'text' ? lines.findIndex((line, index) => startsItemCode(line, index, lines)) : -1;
    if (code <= 0) return { kind, text };
    return { kind, text, leadText: lines.slice(0, code).join('\n').trimEnd() };
  });
  return new UnitBuilder('', ids).build(parts);
}

/** Whether the next item of a list could read as a part of this one, or of its lead line. */
function isUnderLead({ lead, opens, start, text }: TextUnit): boolean {
  const isOpenText = start === undefined && ENDS_WITH_COLON.test(text.trimEnd());
  return lead !== undefined || opens !== undefined || isOpenText;
}

/**
 * The texts of a list block, each lead line once above its items, and null for a thematic break.
 * Nothing in a list ends the items of a lead line, so the items without one come first.
 */
export function itemTexts(units: TextUnit[]): (string | null)[] {
  const ordered = [...units.filter((unit) => !isUnderLead(unit)), ...units.filter(isUnderLead)];
  const leads = new LeadWriter(ordered);
  return ordered.flatMap((unit) =>
    unit.key === undefined ? [null] : [...leads.above(unit), unit.text]
  );
}

/** The units as text again, with their lead lines. */
export function joinTextUnits(units: TextUnit[]): string {
  const leads = new LeadWriter(units);
  return units.flatMap((unit) => [...leads.above(unit), unit.text]).join('\n\n');
}
