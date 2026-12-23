export enum ConfidenceLevel {
  HIGH = 'high',
  MEDIUM = 'medium',
  LOW = 'low',
}

export interface ScoredSection {
  heading: string;
  content: string;
  /** The heading to write above the content, when the block is text. */
  headingLine?: string;
  /** Set for the title of a file, which stands above its other sections. */
  isTitle?: boolean;
  targetBlock: string;
  confidence: number;
  level: ConfidenceLevel;
  /** Optional metadata propagated from parser. */
  metadata?: Record<string, unknown>;
}

export function classifyConfidence(score: number): ConfidenceLevel {
  if (score > 0.8) return ConfidenceLevel.HIGH;
  if (score >= 0.5) return ConfidenceLevel.MEDIUM;
  return ConfidenceLevel.LOW;
}

/** What a text block holds for a section: its heading, then its text. */
export function sectionText(section: ScoredSection): string {
  return [section.headingLine, section.content].filter(Boolean).join('\n\n');
}
