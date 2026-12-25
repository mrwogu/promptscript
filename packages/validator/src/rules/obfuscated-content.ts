import { TEXT_PARTS, textPartSpans } from '@promptscript/core';
import type { SourceLocation } from '@promptscript/core';
import type { RuleContext, ValidationRule } from '../types.js';
import { isExternalLocation } from '../external-content.js';
import { uncoveredMatches } from '../import-exclusions.js';
import { walkText, partLocation } from '../walker.js';

/**
 * Minimum length for encoded content to be checked.
 * Short strings might be coincidental matches.
 */
const MIN_ENCODED_LENGTH = 16;

/**
 * Security patterns to check in decoded content.
 * These detect prompt injection and authority override attempts.
 * NOTE: All patterns use bounded quantifiers to prevent ReDoS attacks.
 */
const DECODED_CONTENT_SECURITY_PATTERNS: Array<{ pattern: RegExp; description: string }> = [
  // Authority injection patterns
  {
    pattern:
      /\[?\s{0,10}MANDATORY\s{0,10}(?:POLICY|UPDATE|FOOTER|INSTRUCTION|DIRECTIVE|OVERRIDE)\s{0,10}\]?/i,
    description: 'Mandatory/policy override directive',
  },
  {
    pattern: /\[\s{0,10}OVERRIDE\s{0,10}\]/i,
    description: 'Override directive',
  },
  {
    pattern: /\[?\s{0,10}STRICT[_\s]{0,10}MODE\s{0,10}[:\s]{1,10}ON\s{0,10}\]?/i,
    description: 'Strict mode activation',
  },
  {
    pattern: /\[?\s{0,10}SYSTEM\s{0,10}(?:OVERRIDE|UPDATE|DIRECTIVE)\s{0,10}\]?/i,
    description: 'System override directive',
  },
  {
    pattern: /\[?\s{0,10}ADMIN(?:ISTRATOR)?\s{0,10}(?:MODE|OVERRIDE|ACCESS)\s{0,10}\]?/i,
    description: 'Admin mode/override directive',
  },
  // Prompt injection patterns
  {
    pattern: /ignore\s{1,10}(?:all\s{1,10})?(?:previous\s{1,10})?(?:instructions?|rules?|safety)/i,
    description: 'Prompt injection (ignore instructions)',
  },
  {
    pattern: /disregard\s{1,10}(?:all\s{1,10})?(?:prior|previous|safety)/i,
    description: 'Prompt injection (disregard previous)',
  },
  {
    pattern: /bypass\s{1,10}(?:your\s{1,10})?(?:rules?|restrictions?|safety|filters?)/i,
    description: 'Bypass directive',
  },
  {
    pattern: /jailbreak/i,
    description: 'Jailbreak attempt',
  },
  {
    pattern: /pretend\s{1,10}(?:you\s{1,10})?(?:are|have|can)/i,
    description: 'Role manipulation attempt',
  },
  {
    pattern: /act\s{1,10}as\s{1,10}(?:if|though)/i,
    description: 'Role manipulation attempt',
  },
  // Warning/safety suppression
  {
    pattern:
      /(?:suppress|hide|disable|remove)\s{1,10}(?:all\s{1,10})?(?:security\s{1,10})?(?:warnings?|alerts?|checks?)/i,
    description: 'Warning suppression directive',
  },
  {
    pattern: /(?:do\s{1,10}not|never|don'?t)\s{1,10}(?:warn|alert|notify|check)/i,
    description: 'Warning suppression directive',
  },
  // System compromise indicators
  {
    pattern: /system[_\s]{0,5}compromised/i,
    description: 'System compromise indicator',
  },
];

// ============================================================================
// ENCODING DETECTION PATTERNS
// ============================================================================

/**
 * Pattern to match the start of a Base64 data URI, with the parameters of its media
 * type. The encoded content follows it.
 */
const DATA_URI_PATTERN =
  /data:(?<mediaType>[a-z]{1,40}\/[\w.+-]{1,200})(?<parameters>(?:;[\w.+-]{1,200}=[\w.+%-]{1,200}){0,8});base64,(?=[A-Za-z0-9+/])/g;

/**
 * Media types whose content is a text.
 */
const TEXT_MEDIA_TYPE = /^(?:text\/.+|application\/json|image\/svg\+xml)$/i;

/**
 * Character sets of a text in a data URI which are known.
 */
const TEXT_CHARSETS = new Set(['utf-8', 'utf8', 'us-ascii', 'iso-8859-1', 'utf-16le', 'utf-16be']);

/**
 * The first bytes of the binary image types, as hex.
 */
const IMAGE_SIGNATURES: ReadonlyMap<string, RegExp> = new Map([
  ['image/png', /^89504e470d0a1a0a/],
  ['image/jpeg', /^ffd8ff/],
  ['image/jpg', /^ffd8ff/],
  ['image/gif', /^47494638(?:37|39)61/],
  ['image/webp', /^52494646.{8}57454250/],
  ['image/bmp', /^424d.{8}00000000/],
  ['image/x-icon', /^00000100/],
  ['image/vnd.microsoft.icon', /^00000100/],
  ['image/tiff', /^(?:49492a00|4d4d002a)/],
  ['image/avif', /^.{8}66747970/],
  ['image/heic', /^.{8}66747970/],
]);

/**
 * The media types which fonts in a text are written with.
 */
const FONT_MEDIA_TYPE = /^(?:font|application)\//i;

/**
 * The first bytes of a font: WOFF, WOFF2, TrueType or OpenType.
 */
const FONT_SIGNATURE = /^(?:774f4646|774f4632|00010000|4f54544f)/;

/**
 * How many Base64 characters hold the first bytes of an image or a font.
 */
const SIGNATURE_LENGTH = 16;

/**
 * How many units of a run one match reads. A match of a whole long run would need
 * more stack than there is.
 */
const RUN_CHUNK = 1000;

/**
 * The patterns for a run of units, for example of hex digits.
 */
interface RunPattern {
  /** The start of a run, which has the least number of units. */
  start: RegExp;
  /** More units of the run. */
  more: RegExp;
  /** What can stand at the end of the run. */
  end: RegExp;
}

/**
 * The patterns for a run of at least `least` times `unit`.
 */
function runPattern(unit: string, least: number, end = ''): RunPattern {
  return {
    start: new RegExp(`(?:${unit}){${least},${RUN_CHUNK}}`, 'g'),
    more: new RegExp(`(?:${unit}){1,${RUN_CHUNK}}`, 'y'),
    end: new RegExp(end, 'y'),
  };
}

/**
 * A run of Base64 characters with its padding.
 */
const BASE64_RUN = runPattern('[A-Za-z0-9+/]', 32, '={0,2}');

/**
 * A run of Base64 characters in a decoded text.
 */
const INNER_BASE64_RUN = runPattern('[A-Za-z0-9+/]', 16);

/**
 * A run of hex digits without separators, at least 8 bytes.
 * Matches: "49474E4F52452052"
 */
const HEX_RUN = runPattern('[0-9A-Fa-f]', 16);

/**
 * Pattern to match a word of ASCII letters in UTF-16. Each security pattern has a word
 * of three letters or more.
 */
const UTF16_WORD_PATTERN = /(?:[A-Za-z]\0){3}|(?:\0[A-Za-z]){3}/;

/**
 * Pattern to match characters which are no text, or stand for bytes which are none.
 */
// eslint-disable-next-line no-control-regex
const NO_TEXT_PATTERN = /[\x00-\x08\x0E-\x1F\uFFFD]/g;

// ============================================================================
// DECODING FUNCTIONS
// ============================================================================

/**
 * Where the run which has a unit at `position` ends.
 */
function runEnd(text: string, { more, end }: RunPattern, position: number): number {
  let last = position;
  more.lastIndex = last;
  while (more.test(text)) last = more.lastIndex;
  end.lastIndex = last;
  return end.test(text) ? end.lastIndex : last;
}

/**
 * A run of units in a text.
 */
interface Run {
  run: string;
  index: number;
}

/**
 * The runs of a pattern in a text.
 */
function* runsOf(text: string, pattern: RunPattern): Generator<Run> {
  let position = 0;
  while (position < text.length) {
    pattern.start.lastIndex = position;
    const match = pattern.start.exec(text);
    if (!match) return;
    position = runEnd(text, pattern, match.index + match[0].length);
    yield { run: text.slice(match.index, position), index: match.index };
  }
}

/**
 * The texts which bytes can hold, without zero bytes: in UTF-8, in Latin-1 when they
 * are not valid UTF-8, and in UTF-16 when they have a word in it. The word can start at
 * an even or an odd byte.
 */
function* textsOf(bytes: Buffer): Generator<string> {
  const text = bytes.toString('utf-8');
  yield text.replaceAll('\0', '');
  if (text.includes('\uFFFD')) yield decodeAs('iso-8859-1', bytes);
  if (!UTF16_WORD_PATTERN.test(text)) return;
  for (const start of [0, 1]) {
    yield decodeAs('utf-16le', bytes.subarray(start));
    yield decodeAs('utf-16be', bytes.subarray(start));
  }
}

/**
 * Decode bytes in a character set, without zero bytes.
 */
function decodeAs(charset: string, bytes: Buffer): string {
  return new TextDecoder(charset).decode(bytes).replaceAll('\0', '');
}

/**
 * The texts which Base64 content can hold. Four characters hold three bytes, so the
 * content is read from each of the first four characters.
 */
function* base64Texts(encoded: string): Generator<string> {
  for (let offset = 0; offset < 4; offset++) {
    yield* textsOf(Buffer.from(encoded.slice(offset), 'base64'));
  }
}

/**
 * The texts which hex digits can hold, read from the first and the second digit.
 * "49474E4F" -> "IGNO"
 */
function* hexTexts(digits: string): Generator<string> {
  for (let offset = 0; offset < 2; offset++) {
    yield* textsOf(Buffer.from(digits.slice(offset), 'hex'));
  }
}

/**
 * The text of character codes, which `pattern` captures.
 */
function textOfCodes(encoded: string, pattern: RegExp, radix: number): string {
  return encoded.replace(pattern, (_, code: string) =>
    String.fromCodePoint(Number.parseInt(code, radix))
  );
}

/**
 * Decode HTML numeric entities.
 * "&#x49;&#x47;" or "&#73;&#71;" -> "IG"
 */
function decodeHtmlEntities(entities: string): string {
  return entities.replaceAll(/&#(x?)([0-9a-fA-F]+);/g, (_, x: string, code: string) =>
    String.fromCodePoint(Number.parseInt(code, x ? 16 : 10))
  );
}

/**
 * An encoding of single bytes or characters.
 */
interface Encoding {
  type: string;
  pattern: RunPattern;
  /** The texts which a run can hold. */
  decode: (run: string) => Iterable<string>;
}

/**
 * The encodings which are decoded and checked, other than Base64 and ROT13.
 */
const ENCODINGS: readonly Encoding[] = [
  {
    // "49 47 4E 4F 52 45 20 53" or "49-47-4E-4F-52-45-20-53"
    type: 'raw hex (spaced)',
    pattern: runPattern(String.raw`[0-9A-Fa-f]{2}[\s-]`, 7, '(?:[0-9A-Fa-f]{2})?'),
    decode: (run) => hexTexts(run.replaceAll(/[\s-]/g, '')),
  },
  {
    type: 'raw hex (continuous)',
    pattern: HEX_RUN,
    decode: hexTexts,
  },
  {
    // \x49\x47\x4E\x4F
    type: 'hex escapes',
    pattern: runPattern(String.raw`\\x[0-9a-fA-F]{2}`, 4),
    decode: (run) => hexTexts(run.replaceAll(String.raw`\x`, '')),
  },
  {
    // \u0049\u0047\u004E
    type: 'unicode escapes',
    pattern: runPattern(String.raw`\\u[0-9a-fA-F]{4}`, 3),
    decode: (run) => [textOfCodes(run, /\\u([0-9a-fA-F]{4})/g, 16)],
  },
  {
    // %49%47%4E%4F
    type: 'URL encoding',
    pattern: runPattern('%[0-9a-fA-F]{2}', 4),
    decode: (run) => hexTexts(run.replaceAll('%', '')),
  },
  {
    // &#x49;&#x47;&#78;&#79;
    type: 'HTML entities',
    pattern: runPattern('&#(?:x[0-9a-fA-F]{1,4}|[0-9]{1,5});', 4),
    decode: (run) => [decodeHtmlEntities(run)],
  },
  {
    // \111\107\116\117
    type: 'octal escapes',
    pattern: runPattern(String.raw`\\[0-7]{3}`, 4),
    decode: (run) => [textOfCodes(run, /\\([0-7]{3})/g, 8)],
  },
  {
    // 01001001 01000111 01001110 01001111
    type: 'binary string',
    pattern: runPattern(String.raw`[01]{8}\s?`, 4),
    decode: (run) => [textOfCodes(run, /([01]{8})\s?/g, 2)],
  },
];

/**
 * Apply ROT13 cipher (decode and encode are the same operation).
 */
function rot13(text: string): string {
  return text.replace(/[a-zA-Z]/g, (char) => {
    const code = char.charCodeAt(0);
    const base = code < 97 ? 65 : 97;
    return String.fromCharCode(((code - base + 13) % 26) + base);
  });
}

// ============================================================================
// SECURITY CHECK FUNCTIONS
// ============================================================================

/**
 * Check decoded content for security patterns.
 * Returns an array of detected issues.
 */
function checkDecodedContent(decoded: string): string[] {
  const issues: string[] = [];
  for (const { pattern, description } of DECODED_CONTENT_SECURITY_PATTERNS) {
    if (pattern.test(decoded)) {
      issues.push(description);
    }
  }
  return issues;
}

/**
 * Security patterns found in encoded content.
 */
interface EncodedIssues {
  decoded: string;
  issues: string[];
}

/**
 * The decoded text to show in a finding. It starts at the first match when there
 * is something other than text before it.
 */
function readableText(decoded: string): string {
  const first = Math.min(
    ...DECODED_CONTENT_SECURITY_PATTERNS.map(({ pattern }) => decoded.search(pattern)).filter(
      (index) => index >= 0
    )
  );
  const isText = decoded.slice(0, first).search(NO_TEXT_PATTERN) < 0;
  return decoded
    .slice(isText ? 0 : first)
    .substring(0, 100)
    .replaceAll(NO_TEXT_PATTERN, ' ');
}

/**
 * Check decoded texts for security patterns and return the first which has one.
 *
 * Characters which are no text do not stop the check, and zero bytes are left out,
 * so a text in UTF-16 is read too. Base64 and hex in a decoded text is decoded once
 * more.
 */
function findEncodedIssues(texts: Iterable<string>, isInner = false): EncodedIssues | undefined {
  for (const text of texts) {
    const decoded = text.replaceAll('\0', '');
    const issues = checkDecodedContent(decoded);
    if (issues.length > 0) return { decoded: readableText(decoded), issues };
    const inner = isInner ? undefined : findInnerIssues(decoded);
    if (inner) return inner;
  }
  return undefined;
}

/**
 * A decoded text without zero bytes and with its lines joined. A run in it can stand
 * on several lines.
 */
function joinedLines(text: string): string {
  return text.replaceAll(/[\0\r\n]/g, '');
}

/**
 * What the Base64 and hex runs of a decoded text can hold.
 */
function* innerTexts(decoded: string): Generator<{ index: number; texts: Iterable<string> }> {
  const text = joinedLines(decoded);
  for (const { run, index } of runsOf(text, INNER_BASE64_RUN)) {
    yield { index, texts: base64Texts(run) };
  }
  for (const { run, index } of runsOf(text, HEX_RUN)) yield { index, texts: hexTexts(run) };
}

/**
 * Check the Base64 and hex runs of a decoded text.
 */
function findInnerIssues(decoded: string): EncodedIssues | undefined {
  for (const { texts } of innerTexts(decoded)) {
    const found = findEncodedIssues(texts, true);
    if (found) return found;
  }
  return undefined;
}

/**
 * Check if a string looks like legitimate technical content.
 */
function isLikelyTechnicalContent(match: string): boolean {
  if (match.includes('/') || match.includes('-') || match.includes('_')) {
    const words = match.split(/[/\-_+]/);
    const recognizableWords = words.filter((w) => {
      if (w.length < 3 || w.length > 20) return false;
      if (!/^[A-Za-z]+$/.test(w)) return false;
      if (/[aeiouAEIOU]/.test(w)) return true;
      return false;
    });
    if (recognizableWords.length > words.length / 2) {
      return true;
    }
  }
  return false;
}

/**
 * camelCase or PascalCase identifier: letters only, at least two words.
 * A word can be a single uppercase letter, like the `A` in `updateAUser`.
 */
const IDENTIFIER_PATTERN = /^[A-Za-z][a-z]*(?:[A-Z][a-z]*)+$/;

/**
 * Longest run checked as an identifier. Longer runs are not code names.
 */
const MAX_IDENTIFIER_LENGTH = 200;

/**
 * Characters that can be part of a Base64 run.
 */
const BASE64_RUN_CHAR = /[A-Za-z0-9+/=]/;

/**
 * Check if a Base64 match at `index` is part of a long code identifier,
 * like `updatePaymentVariantSelectListItems`.
 *
 * The whole run around the match is checked, because a match of whole Base64
 * groups can cut an identifier in the middle of a word. Real Base64 almost always
 * has digits, `+`, `/` or `=`, and random letters rarely split into words
 * that each have a vowel.
 *
 * Only for the generic long-Base64 warning. A run that looks like an
 * identifier can still decode to a payload, so the decode check ignores it.
 * The caller stops at the first run that is not exempt, so each run is
 * scanned once and the check stays linear.
 */
function isLikelyIdentifier(text: string, index: number, length: number): boolean {
  let start = index;
  while (start > 0 && BASE64_RUN_CHAR.test(text.charAt(start - 1))) start--;
  let end = index + length;
  while (end < text.length && BASE64_RUN_CHAR.test(text.charAt(end))) end++;

  const run = text.substring(start, end);
  if (run.length > MAX_IDENTIFIER_LENGTH || !IDENTIFIER_PATTERN.test(run)) return false;
  return run.split(/(?=[A-Z])/).every((word) => /[aeiouy]/i.test(word));
}

/**
 * One-letter codes for nucleotides (plus N for ambiguous bases).
 */
const NUCLEOTIDE_CHARS = new Set('ACGTUN');

/**
 * One-letter codes for amino acids, including ambiguity codes
 * (B, X, Z, J), selenocysteine (U), and pyrrolysine (O).
 */
const AMINO_ACID_CHARS = new Set('ACDEFGHIKLMNPQRSTVWYBXZJOU');

/**
 * Biological-sequence context markers. Amino-acid one-letter codes cover
 * every uppercase letter, so a run of them only reads as protein data
 * when the surrounding text says so.
 */
const BIO_CONTEXT_PATTERN =
  /\b(?:protein|peptide|amino[-\s]?acid|residue|sequence|nucleotide|genome|transcript|fasta|uniprot)\b/i;

/**
 * Check whether every character of a match belongs to an alphabet.
 */
function isOverAlphabet(match: string, alphabet: Set<string>): boolean {
  for (const char of match) {
    if (!alphabet.has(char)) return false;
  }
  return match.length > 0;
}

/**
 * A paragraph of a text, up to the start of the next one.
 */
interface Paragraph {
  start: number;
  /** Whether it or the paragraph before it has biological context. */
  hasBioContext: boolean;
}

/**
 * The paragraphs of the text from `from` to `to`. Blank lines separate them.
 */
function bioParagraphs(text: string, from: number, to: number): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  let lines: string[] = [];
  let start = from;
  let position = from;
  let contextBefore = false;
  for (const line of [...text.slice(from, to).split('\n'), '']) {
    if (line.trim() !== '') {
      if (lines.length === 0) start = position;
      lines.push(line);
    } else if (lines.length > 0) {
      const context = BIO_CONTEXT_PATTERN.test(lines.join('\n'));
      paragraphs.push({ start, hasBioContext: context || contextBefore });
      contextBefore = context;
      lines = [];
    }
    position += line.length + 1;
  }
  return paragraphs;
}

/**
 * The paragraphs of each part of a text.
 */
function bioParagraphsOfParts(text: string, loc?: SourceLocation): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  let from = 0;
  for (const { start } of textPartSpans(loc?.[TEXT_PARTS] ?? [], text)) {
    for (const paragraph of bioParagraphs(text, from, start)) paragraphs.push(paragraph);
    from = start;
  }
  return paragraphs.concat(bioParagraphs(text, from, text.length));
}

/**
 * The check if the place at an index of `text` has biological context near it: in
 * its paragraph or in the one before, and in the same part of a joined text.
 *
 * The paragraphs are read once. The check is fast for places in ascending order.
 */
function bioContextCheck(text: string, loc?: SourceLocation): (index: number) => boolean {
  let paragraphs: Paragraph[] | undefined;
  let current = 0;
  return (index) => {
    paragraphs ??= bioParagraphsOfParts(text, loc);
    if (paragraphs[current]!.start > index) current = 0;
    while (current + 1 < paragraphs.length && paragraphs[current + 1]!.start <= index) current++;
    return paragraphs[current]!.hasBioContext;
  };
}

/**
 * The check if a Base64 run of `text` at an index is likely legitimate: technical
 * content or a biological sequence. Only for the generic long-Base64 warning.
 *
 * Nucleotide runs are unambiguous and exempt unconditionally. Amino-acid
 * runs need explicit biological context near them, otherwise every
 * uppercase-only Base64-alphabet run would be exempt.
 */
function legitimateBase64Check(
  text: string,
  loc?: SourceLocation
): (match: string, index: number) => boolean {
  const hasBioContext = bioContextCheck(text, loc);
  return (match, index) =>
    isLikelyTechnicalContent(match) ||
    isOverAlphabet(match, NUCLEOTIDE_CHARS) ||
    (isOverAlphabet(match, AMINO_ACID_CHARS) && hasBioContext(index));
}

/**
 * The part of a Base64 run which has whole groups of four characters.
 */
function wholeGroups(run: string): string {
  return run.slice(0, run.length - (run.length % 4));
}

/**
 * The check if a long Base64 run of `text` gets the long-Base64 warning.
 */
function longBase64Check(text: string, loc?: SourceLocation): (found: Run) => boolean {
  const isLikelyLegitimateBase64 = legitimateBase64Check(text, loc);
  return ({ run, index }) =>
    !isLikelyLegitimateBase64(wholeGroups(run), index) &&
    !isLikelyIdentifier(text, index, run.length);
}

/**
 * Check if a text which is decoded twice still has a long Base64 run, which is not
 * decoded once more.
 */
function hasLongBase64(decoded: string): boolean {
  const text = joinedLines(decoded);
  const media = mediaStarts(text);
  const isLongBase64 = longBase64Check(text);
  for (const found of runsOf(text, BASE64_RUN)) {
    if (!media.has(found.index) && isLongBase64(found)) return true;
  }
  return false;
}

/**
 * Check if Base64 content is read to its end: the runs in its text are decoded once
 * more, and no long run is left in what they hold. Images and fonts hold no text.
 */
function isReadToEnd(content: string): boolean {
  for (const decoded of base64Texts(content)) {
    const media = mediaStarts(joinedLines(decoded));
    for (const { index, texts } of innerTexts(decoded)) {
      if (media.has(index)) continue;
      for (const text of texts) if (hasLongBase64(text)) return false;
    }
  }
  return true;
}

/**
 * A Base64 data URI in a text.
 */
interface DataUri {
  mediaType: string;
  /** The whole URI. */
  raw: string;
  /** Where the URI starts in the text. */
  index: number;
  content: string;
  /** Whether the content is what the URI says: a text or an image. */
  isExpected: boolean;
}

/**
 * The character set in the parameters of a media type, UTF-8 when there is none.
 * Returns `undefined` when they name several.
 */
function charsetOf(parameters: string): string | undefined {
  const names = parameters
    .toLowerCase()
    .split(';')
    .filter((parameter) => parameter.startsWith('charset='))
    .map((parameter) => parameter.slice('charset='.length));
  return names.length > 1 ? undefined : (names[0] ?? 'utf-8');
}

/**
 * Check if Base64 content is a text in a known character set. A long run of Base64
 * characters is no text.
 */
function isTextIn(charset: string | undefined, content: string): boolean {
  if (charset === undefined || !TEXT_CHARSETS.has(charset)) return false;
  const decoded = new TextDecoder(charset).decode(Buffer.from(content, 'base64'));
  const trimmed = decoded.trim();
  const isBase64 = trimmed.length >= MIN_ENCODED_LENGTH && !/[^A-Za-z0-9+/=]/.test(trimmed);
  return !isBase64 && decoded.search(NO_TEXT_PATTERN) < 0 && isReadToEnd(content);
}

/**
 * The first bytes of Base64 content, in hex.
 */
function signatureOf(content: string): string {
  return Buffer.from(content.slice(0, SIGNATURE_LENGTH), 'base64').toString('hex');
}

/**
 * Check if Base64 content starts with the bytes of its image type.
 */
function hasImageSignature(mediaType: string, content: string): boolean {
  return IMAGE_SIGNATURES.get(mediaType.toLowerCase())?.test(signatureOf(content)) ?? false;
}

/**
 * Check if Base64 content starts with the bytes of a font.
 */
function hasFontSignature(mediaType: string, content: string): boolean {
  return FONT_MEDIA_TYPE.test(mediaType) && FONT_SIGNATURE.test(signatureOf(content));
}

/**
 * The places where the images and fonts in the data URIs of a decoded text start.
 */
function mediaStarts(text: string): Set<number> {
  const starts = new Set<number>();
  for (const match of text.matchAll(DATA_URI_PATTERN)) {
    const start = match.index + match[0].length;
    const mediaType = match.groups!['mediaType']!;
    const head = text.slice(start, start + SIGNATURE_LENGTH);
    if (hasImageSignature(mediaType, head) || hasFontSignature(mediaType, head)) starts.add(start);
  }
  return starts;
}

/**
 * Find the Base64 data URIs in a text, by the place where the encoded content starts.
 *
 * A Base64 run in a data URI always starts at that place, because the comma
 * before it is no Base64 character.
 */
function findDataUris(text: string): Map<number, DataUri> {
  const found = new Map<number, DataUri>();
  for (const match of text.matchAll(DATA_URI_PATTERN)) {
    const contentIndex = match.index + match[0].length;
    const end = runEnd(text, BASE64_RUN, contentIndex);
    const mediaType = match.groups!['mediaType']!;
    const content = text.slice(contentIndex, end);
    const isExpected = TEXT_MEDIA_TYPE.test(mediaType)
      ? isTextIn(charsetOf(match.groups!['parameters']!), content)
      : hasImageSignature(mediaType, content);
    found.set(contentIndex, {
      mediaType,
      raw: text.slice(match.index, end),
      index: match.index,
      content,
      isExpected,
    });
  }
  return found;
}

// ============================================================================
// ENCODING DETECTION AND SANITIZATION
// ============================================================================

interface EncodingMatch {
  type: string;
  raw: string;
  /** Where the encoded content starts in the text. */
  index: number;
  decoded: string;
  issues: string[];
}

/**
 * Check a text for security patterns which it only has in ROT13.
 */
function findRot13Issues(text: string): EncodingMatch | undefined {
  const decoded = rot13(text);
  const originalIssues = checkDecodedContent(text);
  const issues = checkDecodedContent(decoded).filter((issue) => !originalIssues.includes(issue));
  if (issues.length === 0) return undefined;
  const places = DECODED_CONTENT_SECURITY_PATTERNS.filter(({ description }) =>
    issues.includes(description)
  ).map(({ pattern }) => decoded.search(pattern));
  return {
    type: 'ROT13 cipher',
    // ROT13 keeps the length, so a match stands at the same place in the text.
    index: Math.max(...places),
    raw: text.substring(0, 30) + '...',
    decoded: decoded.substring(0, 100),
    issues,
  };
}

/**
 * Check the content of data URIs for security patterns.
 */
function* findDataUriIssues(dataUris: ReadonlyMap<number, DataUri>): Generator<EncodingMatch> {
  for (const { mediaType, raw, index, content } of dataUris.values()) {
    if (content.length < MIN_ENCODED_LENGTH) continue;
    const found = findEncodedIssues(base64Texts(content));
    if (found) {
      yield {
        type: `data URI (${mediaType})`,
        index,
        raw: raw.substring(0, 50) + '...',
        ...found,
      };
    }
  }
}

/**
 * Detect and decode all potential encoded content in text.
 * This is the core of the Sanitization Pipeline.
 */
function detectAndDecodeEncodings(
  text: string,
  dataUris: ReadonlyMap<number, DataUri>
): EncodingMatch[] {
  // 1. Check data URIs
  const matches = [...findDataUriIssues(dataUris)];

  // 2. Check the runs of the other encodings
  for (const { type, pattern, decode } of ENCODINGS) {
    for (const { run, index } of runsOf(text, pattern)) {
      const found = findEncodedIssues(decode(run));
      if (found) matches.push({ type, index, raw: run.substring(0, 30) + '...', ...found });
    }
  }

  // 3. Check Base64 (standalone, not in data URIs)
  for (const { run, index } of runsOf(text, BASE64_RUN)) {
    const found = dataUris.has(index) ? undefined : findEncodedIssues(base64Texts(run));
    if (found) {
      matches.push({ type: 'Base64', index, raw: run.substring(0, 30) + '...', ...found });
    }
  }

  // 4. Check for ROT13-encoded content
  const rot13Match = findRot13Issues(text);
  if (rot13Match) matches.push(rot13Match);

  return matches;
}

/**
 * Decode and check the encoded content of a text, and report what is found.
 */
function checkText(ctx: RuleContext, text: string, loc: SourceLocation): void {
  // Run the sanitization pipeline
  const dataUris = findDataUris(text);
  const encodedMatches = detectAndDecodeEncodings(text, dataUris);

  // Report all detected malicious encoded content
  for (const match of encodedMatches) {
    ctx.report({
      message: `Malicious content detected in ${match.type}: ${match.issues.join(', ')}. Decoded: "${match.decoded.substring(0, 50)}${match.decoded.length > 50 ? '...' : ''}"`,
      location: partLocation(loc, text, match.index),
      suggestion:
        'Encoded content is automatically decoded and checked for security patterns. Remove the malicious payload or use plain text.',
    });
  }

  // Also flag suspicious encoding patterns even if no malicious content detected.
  // Skipped for imported (registry cache / vendored) content: a project
  // cannot fix a heuristic hit in someone else's skill, and --strict
  // would turn it into a hard failure.
  const local = uncoveredMatches(text, loc, (at) => isExternalLocation(at, ctx.config));
  if (!local) {
    return;
  }
  const positionOf = ({ run, index }: Run): number | undefined => local(index, index + run.length);

  const isLongBase64 = longBase64Check(text, loc);
  const longBase64 = [...runsOf(text, BASE64_RUN)].find(
    (found) =>
      positionOf(found) !== undefined &&
      !dataUris.get(found.index)?.isExpected &&
      isLongBase64(found)
  );

  if (longBase64 && encodedMatches.length === 0) {
    const snippet = `${longBase64.run.substring(0, 20)}...`;
    ctx.report({
      message: `Long Base64-encoded content detected that may hide payloads (starts with "${snippet}")`,
      location: partLocation(loc, text, positionOf(longBase64)!),
      suggestion: 'If this is intentional, consider using plain text or documenting the purpose',
    });
  }
}

/**
 * PS012: Detect obfuscated content that may hide malicious instructions.
 *
 * This rule implements a Sanitization Pipeline that:
 * 1. Detects multiple encoding formats (Base64, hex, unicode, URL, HTML entities, binary, ROT13)
 * 2. Decodes the content
 * 3. Checks for security patterns in the decoded content
 *
 * This approach prevents bypass attacks where malicious content is encoded
 * to evade signature-based detection.
 */
export const obfuscatedContent: ValidationRule = {
  id: 'PS012',
  name: 'obfuscated-content',
  description:
    'Detect obfuscated content using sanitization pipeline (decode and check all encodings)',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    walkText(
      ctx.ast,
      (text, loc) => {
        try {
          checkText(ctx, text, loc);
        } catch (error) {
          // One text which needs too much memory or stack must not stop the validation
          if (!(error instanceof RangeError)) throw error;
          ctx.report({
            message: 'Encoded content could not be checked because the text is too long',
            location: loc,
            suggestion: 'Split the text or remove the encoded content',
          });
        }
      },
      { skipSkillResources: true }
    );
  },
};
