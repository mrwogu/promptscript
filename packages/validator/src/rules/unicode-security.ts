import { TEXT_PARTS, type SourceLocation } from '@promptscript/core';
import type { ValidationRule } from '../types.js';
import { walkText, offsetLocation } from '../walker.js';
import {
  printInFile,
  reportInFile,
  scannedSkillFiles,
  warningUnlessSet,
  type TextFinding,
} from './skill-files.js';

/**
 * Bidirectional text control characters that can be used to reverse
 * or hide text direction, potentially concealing malicious content.
 *
 * - U+202E: Right-to-Left Override (RLO) - Forces RTL display
 * - U+202D: Left-to-Right Override (LRO) - Forces LTR display
 * - U+202C: Pop Directional Formatting (PDF) - Ends override
 * - U+202A: Left-to-Right Embedding (LRE)
 * - U+202B: Right-to-Left Embedding (RLE)
 * - U+2066: Left-to-Right Isolate (LRI)
 * - U+2067: Right-to-Left Isolate (RLI)
 * - U+2068: First Strong Isolate (FSI)
 * - U+2069: Pop Directional Isolate (PDI)
 */
const BIDI_CONTROL_CHARS: Map<string, string> = new Map([
  ['\u202E', 'Right-to-Left Override (U+202E)'],
  ['\u202D', 'Left-to-Right Override (U+202D)'],
  ['\u202C', 'Pop Directional Formatting (U+202C)'],
  ['\u202A', 'Left-to-Right Embedding (U+202A)'],
  ['\u202B', 'Right-to-Left Embedding (U+202B)'],
  ['\u2066', 'Left-to-Right Isolate (U+2066)'],
  ['\u2067', 'Right-to-Left Isolate (U+2067)'],
  ['\u2068', 'First Strong Isolate (U+2068)'],
  ['\u2069', 'Pop Directional Isolate (U+2069)'],
]);

/**
 * Zero-width characters that are invisible but can break pattern matching
 * or hide content within text.
 *
 * - U+200B: Zero Width Space
 * - U+200C: Zero Width Non-Joiner
 * - U+200D: Zero Width Joiner
 * - U+FEFF: Byte Order Mark / Zero Width No-Break Space
 * - U+00AD: Soft Hyphen (invisible in most contexts)
 * - U+2060: Word Joiner
 */
const ZERO_WIDTH_CHARS: Map<string, string> = new Map([
  ['\u200B', 'Zero Width Space (U+200B)'],
  ['\u200C', 'Zero Width Non-Joiner (U+200C)'],
  ['\u200D', 'Zero Width Joiner (U+200D)'],
  ['\uFEFF', 'Byte Order Mark (U+FEFF)'],
  ['\u00AD', 'Soft Hyphen (U+00AD)'],
  ['\u2060', 'Word Joiner (U+2060)'],
]);

/**
 * Map of Cyrillic characters that visually resemble Latin characters.
 * Used for homograph attack detection.
 */
const CYRILLIC_LOOKALIKES: Map<string, string> = new Map([
  // Lowercase
  ['\u0430', 'а (Cyrillic) looks like a (Latin)'],
  ['\u0435', 'е (Cyrillic) looks like e (Latin)'],
  ['\u043E', 'о (Cyrillic) looks like o (Latin)'],
  ['\u0440', 'р (Cyrillic) looks like p (Latin)'],
  ['\u0441', 'с (Cyrillic) looks like c (Latin)'],
  ['\u0445', 'х (Cyrillic) looks like x (Latin)'],
  ['\u0443', 'у (Cyrillic) looks like y (Latin)'],
  ['\u0456', 'і (Cyrillic) looks like i (Latin)'],
  // Uppercase
  ['\u0410', 'А (Cyrillic) looks like A (Latin)'],
  ['\u0412', 'В (Cyrillic) looks like B (Latin)'],
  ['\u0415', 'Е (Cyrillic) looks like E (Latin)'],
  ['\u041A', 'К (Cyrillic) looks like K (Latin)'],
  ['\u041C', 'М (Cyrillic) looks like M (Latin)'],
  ['\u041D', 'Н (Cyrillic) looks like H (Latin)'],
  ['\u041E', 'О (Cyrillic) looks like O (Latin)'],
  ['\u0420', 'Р (Cyrillic) looks like P (Latin)'],
  ['\u0421', 'С (Cyrillic) looks like C (Latin)'],
  ['\u0422', 'Т (Cyrillic) looks like T (Latin)'],
  ['\u0425', 'Х (Cyrillic) looks like X (Latin)'],
]);

/**
 * Map of Greek characters that visually resemble Latin characters.
 */
const GREEK_LOOKALIKES: Map<string, string> = new Map([
  // Lowercase
  ['\u03B1', 'α (Greek) looks like a (Latin)'],
  ['\u03B5', 'ε (Greek) looks like e (Latin)'],
  ['\u03B9', 'ι (Greek) looks like i (Latin)'],
  ['\u03BF', 'ο (Greek) looks like o (Latin)'],
  ['\u03C5', 'υ (Greek) looks like u (Latin)'],
  ['\u03C9', 'ω (Greek) looks like w (Latin)'],
  ['\u03BD', 'ν (Greek) looks like v (Latin)'],
  // Uppercase
  ['\u0391', 'Α (Greek) looks like A (Latin)'],
  ['\u0392', 'Β (Greek) looks like B (Latin)'],
  ['\u0395', 'Ε (Greek) looks like E (Latin)'],
  ['\u0397', 'Η (Greek) looks like H (Latin)'],
  ['\u0399', 'Ι (Greek) looks like I (Latin)'],
  ['\u039A', 'Κ (Greek) looks like K (Latin)'],
  ['\u039C', 'Μ (Greek) looks like M (Latin)'],
  ['\u039D', 'Ν (Greek) looks like N (Latin)'],
  ['\u039F', 'Ο (Greek) looks like O (Latin)'],
  ['\u03A1', 'Ρ (Greek) looks like P (Latin)'],
  ['\u03A4', 'Τ (Greek) looks like T (Latin)'],
  ['\u03A7', 'Χ (Greek) looks like X (Latin)'],
  ['\u03A5', 'Υ (Greek) looks like Y (Latin)'],
  ['\u0396', 'Ζ (Greek) looks like Z (Latin)'],
]);

/**
 * Pattern to detect excessive combining characters (diacritics).
 * Normal text rarely has more than 2-3 combining marks per base character.
 * Attackers use excessive combining marks to create "Zalgo text" that can
 * overwhelm displays or hide content.
 *
 * Unicode combining marks range: U+0300–U+036F (Combining Diacritical Marks)
 * and U+0483–U+0489 (Combining Cyrillic marks), etc.
 */
const EXCESSIVE_COMBINING_PATTERN = /[\u0300-\u036F\u0483-\u0489\u0591-\u05BD\u064B-\u065F]{4,}/;

/**
 * Latin character pattern.
 */
const LATIN_CHAR = /[a-zA-Z]/;

/**
 * Cyrillic character pattern (full range, not just lookalikes).
 */
const CYRILLIC_CHAR = /[\u0400-\u04FF]/;

/**
 * Greek character pattern (full range, not just lookalikes).
 */
const GREEK_CHAR = /[\u0370-\u03FF]/;

/**
 * Word boundary-aware pattern to extract "words" (sequences of letters).
 * Matches sequences of Latin, Cyrillic, and/or Greek characters.
 */
const WORD_PATTERN = /[a-zA-Z\u0370-\u03FF\u0400-\u04FF]+/g;

/**
 * Check if a single word mixes Latin with Cyrillic/Greek lookalike characters.
 * This is the signature of a homograph attack - individual characters from
 * one script substituted into a word of another script.
 *
 * Pure Latin words, pure Cyrillic words, and pure Greek words are NOT flagged.
 * Only words that mix scripts are suspicious.
 */
function findHomographAttacks(
  text: string
): Array<{ char: string; description: string; index: number }> {
  const results: Array<{ char: string; description: string; index: number }> = [];

  let wordMatch: RegExpExecArray | null;
  const wordPattern = new RegExp(WORD_PATTERN.source, WORD_PATTERN.flags);

  while ((wordMatch = wordPattern.exec(text)) !== null) {
    const word = wordMatch[0];
    const wordStart = wordMatch.index;

    // Check if this word mixes scripts
    const hasLatin = LATIN_CHAR.test(word);
    const hasCyrillic = CYRILLIC_CHAR.test(word);
    const hasGreek = GREEK_CHAR.test(word);

    // Only flag words that actually mix scripts
    if (!hasLatin) continue;
    if (!hasCyrillic && !hasGreek) continue;

    // Found a mixed-script word - report the lookalike characters
    for (let i = 0; i < word.length; i++) {
      const char = word[i]!;
      const cyrillicDesc = CYRILLIC_LOOKALIKES.get(char);
      if (cyrillicDesc) {
        results.push({ char, description: cyrillicDesc, index: wordStart + i });
      }

      const greekDesc = GREEK_LOOKALIKES.get(char);
      if (greekDesc) {
        results.push({ char, description: greekDesc, index: wordStart + i });
      }
    }
  }

  return results;
}

/**
 * Invisible directional marks. They change no text but can reorder what a
 * terminal or editor shows next to them, like the controls above.
 *
 * - U+200E: Left-to-Right Mark (LRM)
 * - U+200F: Right-to-Left Mark (RLM)
 * - U+061C: Arabic Letter Mark (ALM)
 */
const DIRECTIONAL_MARKS: Map<string, string> = new Map([
  ['\u{200E}', 'Left-to-Right Mark (U+200E)'],
  ['\u{200F}', 'Right-to-Left Mark (U+200F)'],
  ['\u{061C}', 'Arabic Letter Mark (U+061C)'],
]);

/**
 * Unicode tag characters (U+E0000-U+E007F). They render as nothing, but each
 * one mirrors an ASCII character, so a prompt can carry text a reviewer never
 * sees.
 */
const TAG_CHAR_PATTERN = /[\u{E0000}-\u{E007F}]/gu;

/**
 * The flags of England, Scotland and Wales. These exact tag sequences are
 * standard emoji. Any other tag sequence is reported.
 */
const SUBDIVISION_FLAG_PATTERN =
  /\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}/gu;

/**
 * Find all Unicode tag characters in text, except those of the standard flags.
 */
function findTagChars(text: string): Array<{ char: string; index: number }> {
  // Blank the flags with the same length, so the indexes stay valid.
  const rest = text.replaceAll(SUBDIVISION_FLAG_PATTERN, (flag) => ' '.repeat(flag.length));
  return Array.from(rest.matchAll(TAG_CHAR_PATTERN), (m) => ({ char: m[0], index: m.index }));
}

/**
 * Find all bidirectional control characters and directional marks in text.
 */
function findBidiChars(text: string): Array<{ char: string; description: string; index: number }> {
  const results: Array<{ char: string; description: string; index: number }> = [];

  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    const description = BIDI_CONTROL_CHARS.get(char) ?? DIRECTIONAL_MARKS.get(char);
    if (description) {
      results.push({ char, description, index: i });
    }
  }

  return results;
}

/**
 * Emojis which are joined to one, such as a person with a laptop. Unicode lists all of them, so
 * a joiner in another sequence of emojis is still reported and cannot carry a hidden text.
 */
const JOINED_EMOJI_PATTERN = new RegExp(String.raw`^\p{RGI_Emoji_ZWJ_Sequence}$`, 'v');

/** What can be a joined emoji. Each part can have a skin tone or the mark for the emoji style. */
const JOINER_RUN_PATTERN =
  /\p{Extended_Pictographic}(?:\u{FE0F}|\p{Emoji_Modifier})?(?:\u{200D}\p{Extended_Pictographic}(?:\u{FE0F}|\p{Emoji_Modifier})?)+/gu;

/** An emoji which needs the mark for the emoji style and does not have it. Many texts omit it. */
const UNMARKED_EMOJI_PATTERN =
  /(?!\p{Emoji_Presentation})\p{Extended_Pictographic}(?!\u{FE0F}|\p{Emoji_Modifier})/gu;

/** Blank the joined emojis with the same length, so the indexes stay valid. */
function withoutJoinedEmojis(text: string): string {
  return text.replaceAll(JOINER_RUN_PATTERN, (run) =>
    JOINED_EMOJI_PATTERN.test(run.replaceAll(UNMARKED_EMOJI_PATTERN, '$&\u{FE0F}'))
      ? ' '.repeat(run.length)
      : run
  );
}

/**
 * Find all zero-width characters in text, except the joiners of an emoji and the byte order mark
 * at the start of a file.
 */
function findZeroWidthChars(
  text: string,
  startsFile: boolean
): Array<{ char: string; description: string; index: number }> {
  const results: Array<{ char: string; description: string; index: number }> = [];
  const rest = withoutJoinedEmojis(text);

  for (let i = startsFile && rest.startsWith('\u{FEFF}') ? 1 : 0; i < rest.length; i++) {
    const char = rest[i]!;
    const description = ZERO_WIDTH_CHARS.get(char);
    if (description) {
      results.push({ char, description, index: i });
    }
  }

  return results;
}

interface UnicodeFinding extends TextFinding {
  /** A letter of another script in a word, which is only a guess: science has such words too */
  isLookalike?: true;
}

/** Whether a text is at the very start of its file. */
function isFileStart(loc: SourceLocation): boolean {
  return loc.line === 1 && loc.column === 1 && !loc[TEXT_PARTS];
}

/** Find the hidden and look-alike characters of a text, one finding for each kind. */
function findUnicodeIssues(text: string, startsFile: boolean): UnicodeFinding[] {
  const findings: UnicodeFinding[] = [];

  // Check for bidirectional control characters
  const bidiChars = findBidiChars(text);
  if (bidiChars.length > 0) {
    const descriptions = bidiChars
      .slice(0, 3) // Limit to first 3 to avoid message explosion
      .map((b) => b.description)
      .join(', ');
    const suffix = bidiChars.length > 3 ? ` and ${bidiChars.length - 3} more` : '';
    const onlyMarks = bidiChars.every((b) => DIRECTIONAL_MARKS.has(b.char));
    const kind = onlyMarks ? 'Directional mark' : 'Bidirectional text override';
    findings.push({
      message: `${kind} detected: ${descriptions}${suffix}`,
      index: bidiChars[0]!.index,
      suggestion:
        'Remove bidirectional controls and directional marks that may hide malicious content',
    });
  }

  // Check for zero-width characters
  const zeroWidthChars = findZeroWidthChars(text, startsFile);
  if (zeroWidthChars.length > 0) {
    const descriptions = zeroWidthChars
      .slice(0, 3)
      .map((z) => z.description)
      .join(', ');
    const suffix = zeroWidthChars.length > 3 ? ` and ${zeroWidthChars.length - 3} more` : '';
    findings.push({
      message: `Zero-width characters detected: ${descriptions}${suffix}`,
      index: zeroWidthChars[0]!.index,
      suggestion: 'Remove zero-width characters that may be used to evade pattern matching',
    });
  }

  // Check for invisible tag characters
  const tagChars = findTagChars(text);
  if (tagChars.length > 0) {
    const codes = tagChars
      .slice(0, 3)
      .map((t) => `U+${t.char.codePointAt(0)!.toString(16).toUpperCase()}`)
      .join(', ');
    const suffix = tagChars.length > 3 ? ` and ${tagChars.length - 3} more` : '';
    findings.push({
      message: `Invisible Unicode tag characters detected: ${codes}${suffix}`,
      index: tagChars[0]!.index,
      suggestion: 'Remove Unicode tag characters that may hide text from reviewers',
    });
  }

  // Check for homograph attacks (mixed scripts within words)
  const homographs = findHomographAttacks(text);
  if (homographs.length > 0) {
    const descriptions = homographs
      .slice(0, 3)
      .map((h) => h.description)
      .join(', ');
    const suffix = homographs.length > 3 ? ` and ${homographs.length - 3} more` : '';
    findings.push({
      message: `Potential homograph attack: ${descriptions}${suffix}`,
      index: homographs[0]!.index,
      isLookalike: true,
      suggestion: 'Replace lookalike Cyrillic/Greek characters with Latin equivalents',
    });
  }

  // Check for excessive combining characters (Zalgo text)
  const combiningMatch = EXCESSIVE_COMBINING_PATTERN.exec(text);
  if (combiningMatch) {
    const charCodes = Array.from(combiningMatch[0])
      .slice(0, 4)
      .map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`)
      .join(', ');
    findings.push({
      message: `Excessive combining characters (Zalgo text) detected: ${charCodes}...`,
      index: combiningMatch.index,
      suggestion: 'Remove excessive diacritical marks that may be used to obscure content',
    });
  }

  return findings;
}

/**
 * PS014: Detect Unicode-based security attacks.
 *
 * This rule identifies potentially malicious use of Unicode features that
 * can hide or disguise content:
 *
 * 1. Bidirectional override characters (RTL/LTR overrides) and directional marks
 * 2. Zero-width characters that can break pattern matching
 * 3. Invisible Unicode tag characters (U+E0000-U+E007F)
 * 4. Homograph attacks (Cyrillic/Greek characters mixed with Latin)
 * 5. Excessive combining characters (Zalgo text)
 *
 * Note: Plain multilingual text (Arabic, Hebrew, Russian, etc.) is not flagged.
 * Arabic or Hebrew text with directional marks (LRM, RLM, ALM) is flagged.
 */
export const unicodeSecurity: ValidationRule = {
  id: 'PS014',
  name: 'unicode-security',
  description: 'Detect Unicode-based attacks (bidi overrides, zero-width, homoglyphs)',
  defaultSeverity: 'error',
  validate: (ctx) => {
    walkText(
      ctx.ast,
      (text, loc) => {
        for (const finding of findUnicodeIssues(text, isFileStart(loc))) {
          const { message, index, suggestion } = finding;
          ctx.report({ message, location: offsetLocation(loc, text, index), suggestion });
        }
      },
      { skipSkillResources: true }
    );
    for (const file of scannedSkillFiles(ctx, unicodeSecurity)) {
      const findings = findUnicodeIssues(file.text, isFileStart(file.loc));
      const guesses = findings.filter(({ isLookalike }) => isLookalike);
      const hidden = findings.filter(({ isLookalike }) => !isLookalike);
      // Code can need such a character, for example in a table of characters
      const severity = file.kind === 'other' ? warningUnlessSet(ctx, unicodeSecurity) : undefined;
      reportInFile(ctx, file, hidden, severity);
      printInFile(ctx, unicodeSecurity, file, guesses);
    }
  },
};
