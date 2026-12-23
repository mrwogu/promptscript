import { type ScoredSection, classifyConfidence } from './confidence.js';
import type { MarkdownSection } from './parsers/markdown.js';

const IDENTITY_PATTERN = /\byou are\b/i;
const KNOWLEDGE_HEADINGS = /^(testing|commands|cli|scripts|build|setup|installation|development)$/i;
/** The names of the block itself. Every other heading says something that a list cannot hold. */
const RESTRICTION_HEADINGS = /^(don'?ts?|restrictions?|forbidden)$/i;

export function mapSections(sections: MarkdownSection[], fileName = ''): ScoredSection[] {
  return sections.map((section) => classifySection(section, fileName));
}

function classifySection(section: MarkdownSection, fileName: string): ScoredSection {
  if (section.metadata?.['type'] === 'instruction') {
    return { ...scored(section, 'guards', 0.95), metadata: section.metadata };
  }

  const { heading, content } = section;
  const asText = (targetBlock: string, confidence: number): ScoredSection => ({
    ...scored(section, targetBlock, confidence),
    headingLine: headingLine(section, fileName),
  });

  // Check identity pattern in content
  if (IDENTITY_PATTERN.test(content)) {
    return asText('identity', 0.9);
  }

  // Preamble (no heading, first section) is likely the project description
  if (!heading && section.level === 0) {
    return asText('identity', 0.7);
  }

  if (RESTRICTION_HEADINGS.test(heading)) {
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
