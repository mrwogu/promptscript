import { type ScoredSection, classifyConfidence } from './confidence.js';
import type { MarkdownSection } from './parsers/markdown.js';

const IDENTITY_PATTERN = /\byou are\b/i;
const KNOWLEDGE_HEADINGS = /^(testing|commands|cli|scripts|build|setup|installation|development)$/i;
/** The names of the block itself. Every other heading says something that a list cannot hold. */
const RESTRICTION_HEADINGS = /^(don'?ts?|restrictions?|forbidden)$/i;

/** A section with its subsections, which never go to another block. */
interface Unit extends MarkdownSection {
  /** The text before the first subsection. */
  ownContent: string;
  hasSubsections: boolean;
  isTitle?: boolean;
}

export function mapSections(sections: MarkdownSection[], fileName = ''): ScoredSection[] {
  return groupSubsections(sections).map((unit) => classifySection(unit, fileName));
}

/**
 * The shallowest heading level starts a unit, and deeper headings belong to it. A single first
 * level heading at the start is the title of the file, so the level below it starts the units.
 * A title that says "Don'ts" is not such a title.
 */
function groupSubsections(sections: MarkdownSection[]): Unit[] {
  const headed = sections.filter((section) => section.level > 0);
  const [first, ...rest] = headed;
  const title =
    first?.level === 1 &&
    rest.every((section) => section.level > 1) &&
    !RESTRICTION_HEADINGS.test(first.heading)
      ? first
      : undefined;
  const unitLevel = Math.min(...(title ? rest : headed).map((section) => section.level));

  const units: Unit[] = [];
  let root: MarkdownSection | undefined;
  for (const section of sections) {
    const unit = units.at(-1);
    if (unit && root !== title && section.level > Math.max(unitLevel, unit.level || Infinity)) {
      const heading = `${'#'.repeat(section.level)} ${section.heading}`;
      unit.content = [unit.content, heading, section.content].filter(Boolean).join('\n\n');
      unit.hasSubsections = true;
    } else {
      root = section;
      units.push({
        ...section,
        ownContent: section.content,
        hasSubsections: false,
        ...(section === title && { isTitle: true }),
      });
    }
  }
  return units;
}

function classifySection(section: Unit, fileName: string): ScoredSection {
  if (section.metadata?.['type'] === 'instruction') {
    return { ...scored(section, 'guards', 0.95), metadata: section.metadata };
  }

  const { heading, ownContent } = section;
  const asText = (targetBlock: string, confidence: number): ScoredSection => ({
    ...scored(section, targetBlock, confidence),
    headingLine: headingLine(section, fileName),
    ...(section.isTitle && { isTitle: true }),
  });

  // Check identity pattern in content
  if (IDENTITY_PATTERN.test(ownContent)) {
    return asText('identity', 0.9);
  }

  // Preamble (no heading, first section) is likely the project description
  if (!heading && section.level === 0) {
    return asText('identity', 0.7);
  }

  // A list of restrictions cannot hold the headings of subsections
  if (RESTRICTION_HEADINGS.test(heading) && !section.hasSubsections) {
    return scored(section, 'restrictions', 0.9);
  }

  if (KNOWLEDGE_HEADINGS.test(heading)) {
    return asText('knowledge', 0.85);
  }

  // Lists stay here too: under @standards or @restrictions their heading would be lost
  return asText('context', 0.3);
}

/** A first level heading that only repeats the file name says nothing. */
function headingLine(section: MarkdownSection, fileName: string): string | undefined {
  const { heading, level } = section;
  const isFileName = level === 1 && heading.toLowerCase() === fileName.toLowerCase();
  return heading && !isFileName ? `${'#'.repeat(level)} ${heading}` : undefined;
}

function scored(section: MarkdownSection, targetBlock: string, confidence: number): ScoredSection {
  return {
    heading: section.heading,
    content: section.content,
    targetBlock,
    confidence,
    level: classifyConfidence(confidence),
    ...(section.metadata && { metadata: section.metadata }),
  };
}
