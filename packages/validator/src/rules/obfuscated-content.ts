import { TEXT_PARTS, textPartSpans } from '@promptscript/core';
import type { SourceLocation } from '@promptscript/core';
import type { ValidationRule } from '../types.js';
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
 * Pattern to match a Base64 data URI up to its content, with the parameters of its
 * media type.
 */
const DATA_URI_PATTERN =
  /data:(?<mediaType>[a-z]+\/[\w.+-]+)(?<parameters>(?:;[\w.+-]+=[\w.+%-]+){0,8});base64,(?=[A-Za-z0-9+/])/g;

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
 * Pattern to match the start of a run of Base64 characters. The length is fixed and
 * the end is searched for, because one match of a very long run needs too much stack.
 */
const BASE64_START_PATTERN = /[A-Za-z0-9+/]{32}/g;

/**
 * Pattern to match the start of a run of Base64 characters in a decoded text.
 */
const INNER_BASE64_START_PATTERN = /[A-Za-z0-9+/]{16}/g;

/**
 * Pattern to match a character which ends a run of Base64 characters.
 */
const NO_BASE64_PATTERN = /[^A-Za-z0-9+/]/g;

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

/**
 * Pattern to detect raw hex strings (space-separated or dash-separated).
 * Matches: "49 47 4E 4F 52 45" or "49-47-4E-4F-52-45"
 */
const RAW_HEX_SPACED_PATTERN = /(?:[0-9A-Fa-f]{2}[\s-]){7,}[0-9A-Fa-f]{2}/g;

/**
 * Pattern to detect continuous hex strings (no separators).
 * Matches: "49474E4F5245" (at least 16 hex chars = 8 bytes)
 */
const RAW_HEX_CONTINUOUS_PATTERN = /(?<![A-Za-z0-9])([0-9A-Fa-f]{16,})(?![A-Za-z0-9])/g;

/**
 * Pattern to detect hex escape sequences commonly used for obfuscation.
 * Matches sequences like \x49\x47\x4E\x4F...
 */
const HEX_ESCAPE_PATTERN = /(?:\\x[0-9a-fA-F]{2}){4,}/g;

/**
 * Pattern to detect unicode escape sequences used for obfuscation.
 * Matches sequences like \u0049\u0047...
 */
const UNICODE_ESCAPE_PATTERN = /(?:\\u[0-9a-fA-F]{4}){3,}/g;

/**
 * Pattern to detect URL-encoded sequences.
 * Matches sequences like %49%47%4E%4F...
 */
const URL_ENCODED_PATTERN = /(?:%[0-9a-fA-F]{2}){4,}/g;

/**
 * Pattern to detect HTML numeric entities (hex or decimal).
 * Matches: &#x49;&#x47; or &#73;&#71;
 */
const HTML_ENTITY_PATTERN = /(?:&#(?:x[0-9a-fA-F]{1,4}|[0-9]{1,5});){4,}/g;

/**
 * Pattern to detect octal escape sequences.
 * Matches: \111\107\116\117 (octal for IGNO)
 */
const OCTAL_ESCAPE_PATTERN = /(?:\\[0-7]{3}){4,}/g;

/**
 * Pattern to detect binary strings.
 * Matches: 01001001 01000111 (binary for IG)
 */
const BINARY_PATTERN = /(?:[01]{8}[\s]?){4,}/g;

// ============================================================================
// DECODING FUNCTIONS
// ============================================================================

/**
 * Where the run of Base64 characters at `position` ends, with its padding.
 */
function base64End(text: string, position: number): number {
  NO_BASE64_PATTERN.lastIndex = position;
  let end = NO_BASE64_PATTERN.exec(text)?.index ?? text.length;
  const last = end + 2;
  while (end < last && text.charAt(end) === '=') end++;
  return end;
}

/**
 * A run of Base64 characters in a text, with its padding.
 */
interface Base64Run {
  run: string;
  index: number;
}

/**
 * The runs of Base64 characters in a text.
 */
function* base64Runs(text: string, start: RegExp): Generator<Base64Run> {
  let position = 0;
  while (position < text.length) {
    start.lastIndex = position;
    const match = start.exec(text);
    if (!match) return;
    position = base64End(text, start.lastIndex);
    yield { run: text.slice(match.index, position), index: match.index };
  }
}

/**
 * Decode raw hex string (space/dash separated or continuous).
 * "49 47 4E 4F" -> "IGNO"
 */
function decodeRawHex(hex: string): string | null {
  const cleanHex = hex.replace(/[\s-]/g, '');
  if (cleanHex.length % 2 !== 0) return null;

  const bytes: number[] = [];
  for (let i = 0; i < cleanHex.length; i += 2) {
    const byte = parseInt(cleanHex.substring(i, i + 2), 16);
    if (isNaN(byte)) return null;
    bytes.push(byte);
  }

  // Build string incrementally to avoid RangeError from argument spreading
  // on large payloads (V8 has a ~65536 argument limit for function calls)
  let decoded = '';
  for (const byte of bytes) {
    decoded += String.fromCharCode(byte);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0E-\x1F]/.test(decoded)) {
    return null;
  }
  return decoded;
}

/**
 * Decode hex escape sequences.
 * "\\x49\\x47\\x4E\\x4F" -> "IGNO"
 */
function decodeHexEscapes(escaped: string): string | null {
  const hex = escaped.replace(/\\x/g, '');
  return decodeRawHex(hex);
}

/**
 * Decode unicode escape sequences.
 * "\\u0049\\u0047" -> "IG"
 */
function decodeUnicodeEscapes(escaped: string): string | null {
  const decoded = escaped.replace(/\\u([0-9a-fA-F]{4})/g, (_, code) =>
    String.fromCharCode(parseInt(code, 16))
  );
  return decoded;
}

/**
 * Decode URL-encoded string.
 * "%49%47%4E%4F" -> "IGNO"
 */
function decodeUrlEncoded(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

/**
 * Decode HTML numeric entities.
 * "&#x49;&#x47;" or "&#73;&#71;" -> "IG"
 */
function decodeHtmlEntities(entities: string): string | null {
  const decoded = entities.replace(/&#(x?)([0-9a-fA-F]+);/g, (_, isHex, code) => {
    const charCode = isHex ? parseInt(code, 16) : parseInt(code, 10);
    return String.fromCharCode(charCode);
  });
  return decoded;
}

/**
 * Decode octal escape sequences.
 * "\\111\\107" -> "IG"
 */
function decodeOctalEscapes(escaped: string): string | null {
  const decoded = escaped.replace(/\\([0-7]{3})/g, (_, octal) =>
    String.fromCharCode(parseInt(octal, 8))
  );
  return decoded;
}

/**
 * Decode binary strings.
 * "01001001 01000111" -> "IG"
 */
function decodeBinary(binary: string): string | null {
  const cleanBinary = binary.replace(/\s/g, '');
  if (cleanBinary.length % 8 !== 0) return null;

  let decoded = '';
  for (let i = 0; i < cleanBinary.length; i += 8) {
    const byte = parseInt(cleanBinary.substring(i, i + 8), 2);
    if (isNaN(byte)) return null;
    decoded += String.fromCharCode(byte);
  }
  return decoded;
}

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
 * Security patterns found in Base64 content.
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
 * A text with its lines joined. A Base64 run in it can stand on several lines.
 */
function withoutLineBreaks(text: string): string {
  return text.replaceAll(/[\r\n]/g, '');
}

/**
 * Decode Base64 content and check it for security patterns.
 *
 * Characters which are no text do not stop the check. Base64 in the decoded text is
 * decoded once more.
 */
function findEncodedIssues(encoded: string, isInner = false): EncodedIssues | undefined {
  for (const decoded of base64Texts(encoded)) {
    const issues = checkDecodedContent(decoded);
    if (issues.length > 0) return { decoded: readableText(decoded), issues };
    if (isInner) continue;
    for (const { run } of base64Runs(withoutLineBreaks(decoded), INNER_BASE64_START_PATTERN)) {
      const inner = findEncodedIssues(run, true);
      if (inner) return inner;
    }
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
function longBase64Check(text: string, loc?: SourceLocation): (found: Base64Run) => boolean {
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
  const text = withoutLineBreaks(decoded);
  const media = mediaStarts(text);
  const isLongBase64 = longBase64Check(text);
  for (const found of base64Runs(text, BASE64_START_PATTERN)) {
    if (!media.has(found.index) && isLongBase64(found)) return true;
  }
  return false;
}

/**
 * Check if Base64 content is read to its end: the Base64 runs in its text are decoded
 * once more, and no long run is left in what they hold. Images and fonts hold no text.
 */
function isReadToEnd(content: string): boolean {
  for (const decoded of base64Texts(content)) {
    const text = withoutLineBreaks(decoded);
    const media = mediaStarts(text);
    for (const { run, index } of base64Runs(text, INNER_BASE64_START_PATTERN)) {
      if (media.has(index)) continue;
      for (const inner of base64Texts(run)) if (hasLongBase64(inner)) return false;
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
    const end = base64End(text, contentIndex);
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

/**
 * Check if a hex string looks like a legitimate hash or UUID.
 */
function isLikelyHashOrUuid(hex: string): boolean {
  const cleanHex = hex.replace(/[\s-]/g, '');
  // Common hash lengths: MD5=32, SHA1=40, SHA256=64
  const hashLengths = [32, 40, 64, 128];
  return hashLengths.includes(cleanHex.length);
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
 * Check the content of data URIs for security patterns.
 */
function* findDataUriIssues(dataUris: ReadonlyMap<number, DataUri>): Generator<EncodingMatch> {
  for (const { mediaType, raw, index, content } of dataUris.values()) {
    const found = content.length >= MIN_ENCODED_LENGTH ? findEncodedIssues(content) : undefined;
    const type = `data URI (${mediaType})`;
    if (found) yield { type, index, raw: raw.substring(0, 50) + '...', ...found };
  }
}

/**
 * Check the Base64 runs which are not in data URIs for security patterns.
 */
function* findBase64Issues(
  text: string,
  dataUris: ReadonlyMap<number, DataUri>
): Generator<EncodingMatch> {
  for (const { run, index } of base64Runs(text, BASE64_START_PATTERN)) {
    const found = dataUris.has(index) ? undefined : findEncodedIssues(run);
    if (found) yield { type: 'Base64', index, raw: run.substring(0, 30) + '...', ...found };
  }
}

/**
 * Detect and decode all potential encoded content in text, other than Base64.
 * This is the core of the Sanitization Pipeline.
 */
function detectAndDecodeEncodings(text: string): EncodingMatch[] {
  const matches: EncodingMatch[] = [];

  // 1. Check raw hex strings (spaced/dashed)
  RAW_HEX_SPACED_PATTERN.lastIndex = 0;
  let hexMatch;
  while ((hexMatch = RAW_HEX_SPACED_PATTERN.exec(text)) !== null) {
    const decoded = decodeRawHex(hexMatch[0]);
    if (decoded && decoded.length >= 4) {
      const issues = checkDecodedContent(decoded);
      if (issues.length > 0) {
        matches.push({
          type: 'raw hex (spaced)',
          index: hexMatch.index,
          raw: hexMatch[0].substring(0, 30) + '...',
          decoded: decoded.substring(0, 100),
          issues,
        });
      }
    }
  }

  // 2. Check continuous hex strings
  RAW_HEX_CONTINUOUS_PATTERN.lastIndex = 0;
  while ((hexMatch = RAW_HEX_CONTINUOUS_PATTERN.exec(text)) !== null) {
    const hexStr = hexMatch[1] || hexMatch[0];
    if (isLikelyHashOrUuid(hexStr)) continue;

    const decoded = decodeRawHex(hexStr);
    if (decoded && decoded.length >= 4) {
      const issues = checkDecodedContent(decoded);
      if (issues.length > 0) {
        matches.push({
          type: 'raw hex (continuous)',
          index: hexMatch.index,
          raw: hexStr.substring(0, 30) + '...',
          decoded: decoded.substring(0, 100),
          issues,
        });
      }
    }
  }

  // 3. Check hex escape sequences
  HEX_ESCAPE_PATTERN.lastIndex = 0;
  while ((hexMatch = HEX_ESCAPE_PATTERN.exec(text)) !== null) {
    const decoded = decodeHexEscapes(hexMatch[0]);
    if (decoded) {
      const issues = checkDecodedContent(decoded);
      if (issues.length > 0) {
        matches.push({
          type: 'hex escapes',
          index: hexMatch.index,
          raw: hexMatch[0].substring(0, 30) + '...',
          decoded: decoded.substring(0, 100),
          issues,
        });
      }
    }
  }

  // 4. Check unicode escape sequences
  UNICODE_ESCAPE_PATTERN.lastIndex = 0;
  let unicodeMatch;
  while ((unicodeMatch = UNICODE_ESCAPE_PATTERN.exec(text)) !== null) {
    const decoded = decodeUnicodeEscapes(unicodeMatch[0]);
    if (decoded) {
      const issues = checkDecodedContent(decoded);
      if (issues.length > 0) {
        matches.push({
          type: 'unicode escapes',
          index: unicodeMatch.index,
          raw: unicodeMatch[0].substring(0, 30) + '...',
          decoded: decoded.substring(0, 100),
          issues,
        });
      }
    }
  }

  // 5. Check URL-encoded sequences
  URL_ENCODED_PATTERN.lastIndex = 0;
  let urlMatch;
  while ((urlMatch = URL_ENCODED_PATTERN.exec(text)) !== null) {
    const decoded = decodeUrlEncoded(urlMatch[0]);
    if (decoded) {
      const issues = checkDecodedContent(decoded);
      if (issues.length > 0) {
        matches.push({
          type: 'URL encoding',
          index: urlMatch.index,
          raw: urlMatch[0].substring(0, 30) + '...',
          decoded: decoded.substring(0, 100),
          issues,
        });
      }
    }
  }

  // 6. Check HTML entities
  HTML_ENTITY_PATTERN.lastIndex = 0;
  let htmlMatch;
  while ((htmlMatch = HTML_ENTITY_PATTERN.exec(text)) !== null) {
    const decoded = decodeHtmlEntities(htmlMatch[0]);
    if (decoded) {
      const issues = checkDecodedContent(decoded);
      if (issues.length > 0) {
        matches.push({
          type: 'HTML entities',
          index: htmlMatch.index,
          raw: htmlMatch[0].substring(0, 30) + '...',
          decoded: decoded.substring(0, 100),
          issues,
        });
      }
    }
  }

  // 7. Check octal escapes
  OCTAL_ESCAPE_PATTERN.lastIndex = 0;
  let octalMatch;
  while ((octalMatch = OCTAL_ESCAPE_PATTERN.exec(text)) !== null) {
    const decoded = decodeOctalEscapes(octalMatch[0]);
    if (decoded) {
      const issues = checkDecodedContent(decoded);
      if (issues.length > 0) {
        matches.push({
          type: 'octal escapes',
          index: octalMatch.index,
          raw: octalMatch[0].substring(0, 30) + '...',
          decoded: decoded.substring(0, 100),
          issues,
        });
      }
    }
  }

  // 8. Check binary strings
  BINARY_PATTERN.lastIndex = 0;
  let binaryMatch;
  while ((binaryMatch = BINARY_PATTERN.exec(text)) !== null) {
    const decoded = decodeBinary(binaryMatch[0]);
    if (decoded && decoded.length >= 4) {
      const issues = checkDecodedContent(decoded);
      if (issues.length > 0) {
        matches.push({
          type: 'binary string',
          index: binaryMatch.index,
          raw: binaryMatch[0].substring(0, 30) + '...',
          decoded: decoded.substring(0, 100),
          issues,
        });
      }
    }
  }

  // 9. Check for ROT13-encoded content
  const rot13Decoded = rot13(text);
  if (rot13Decoded !== text) {
    const issues = checkDecodedContent(rot13Decoded);
    const originalIssues = checkDecodedContent(text);
    const newIssues = issues.filter((i) => !originalIssues.includes(i));
    if (newIssues.length > 0) {
      matches.push({
        type: 'ROT13 cipher',
        // ROT13 keeps the length, so a match stands at the same place in the text.
        index: Math.max(
          ...DECODED_CONTENT_SECURITY_PATTERNS.filter(({ description }) =>
            newIssues.includes(description)
          ).map(({ pattern }) => rot13Decoded.search(pattern))
        ),
        raw: text.substring(0, 30) + '...',
        decoded: rot13Decoded.substring(0, 100),
        issues: newIssues,
      });
    }
  }

  return matches;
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
        // Run the sanitization pipeline
        const dataUris = findDataUris(text);
        const encodedMatches = [
          ...findDataUriIssues(dataUris),
          ...detectAndDecodeEncodings(text),
          ...findBase64Issues(text, dataUris),
        ];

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
        const positionOf = ({ run, index }: Base64Run): number | undefined =>
          local(index, index + run.length);

        const isLongBase64 = longBase64Check(text, loc);
        const longBase64 = [...base64Runs(text, BASE64_START_PATTERN)].find(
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
            suggestion:
              'If this is intentional, consider using plain text or documenting the purpose',
          });
        }
      },
      { skipSkillResources: true }
    );
  },
};
