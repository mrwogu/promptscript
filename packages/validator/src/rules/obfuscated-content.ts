import { TEXT_PARTS, textPartSpans } from '@promptscript/core';
import type { EqualSkillCopies, SourceLocation } from '@promptscript/core';
import type { RuleContext, ValidationRule } from '../types.js';
import { isExternalLocation } from '../external-content.js';
import { openPlace, uncoveredMatches } from '../import-exclusions.js';
import { walkText, partLocation } from '../walker.js';
import {
  printInFile,
  reportInFile,
  scannedSkillFiles,
  type SkillFile,
  type TextFinding,
} from './skill-files.js';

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
  /data:(?<mediaType>[a-z]{1,40}\/[\w.+-]{1,200})(?<parameters>(?:;[\w.+-]{1,200}=[\w.+%-]{1,200}){0,8});base64,(?:\\\r?\n[ \t]{0,200})?(?=[A-Za-z0-9+/])/g;

/**
 * Media types whose content is a text.
 */
const TEXT_MEDIA_TYPE = /^(?:text\/.+|application\/json|image\/svg(?:\+xml)?)$/i;

/**
 * Character sets of a text in a data URI which are known.
 */
const TEXT_CHARSETS = new Set(['utf-8', 'utf8', 'us-ascii', 'iso-8859-1', 'utf-16le', 'utf-16be']);

/**
 * The first bytes of the binary image types, as hex.
 */
const IMAGE_SIGNATURES: ReadonlyMap<string, RegExp> = new Map([
  ['image/png', /^89504e470d0a1a0a/],
  ['image/x-png', /^89504e470d0a1a0a/],
  ['image/apng', /^89504e470d0a1a0a/],
  ['image/jpeg', /^ffd8ff/],
  ['image/jpg', /^ffd8ff/],
  ['image/pjpeg', /^ffd8ff/],
  ['image/gif', /^47494638(?:37|39)61/],
  ['image/webp', /^52494646.{8}57454250/],
  ['image/bmp', /^424d.{8}00000000/],
  ['image/x-ms-bmp', /^424d.{8}00000000/],
  ['image/x-icon', /^00000[12]00/],
  ['image/vnd.microsoft.icon', /^00000[12]00/],
  ['image/tiff', /^(?:49492a00|4d4d002a)/],
  ['image/avif', /^.{8}66747970/],
  ['image/heic', /^.{8}66747970/],
  ['image/heif', /^.{8}66747970/],
  ['image/jxl', /^(?:ff0a|0000000c4a584c20)/],
  ['image/jp2', /^0000000c6a502020/],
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
 * How many characters a Base64 run has at least.
 */
const BASE64_RUN_LENGTH = 32;

/**
 * A run of Base64 characters with its padding.
 */
const BASE64_RUN = runPattern('[A-Za-z0-9+/]', BASE64_RUN_LENGTH, '={0,2}');

/**
 * Pattern to match the short last line of a wrapped Base64 run.
 */
const LAST_LINE_PATTERN = /\s{1,200}([A-Za-z0-9+/]{1,31})(?![A-Za-z0-9+/])/y;

/**
 * A line of a Base64 run which is wrapped too short for `BASE64_RUN`.
 */
const SHORT_LINE_PATTERN = /^[A-Za-z0-9+/]{1,31}$/;

/**
 * The end of the line before short lines, which can be the start of their run.
 */
const SHORT_HEAD_PATTERN = /(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{1,31}$/;

/**
 * The start of the line after short lines, which can be the end of their run.
 */
const SHORT_TAIL_PATTERN = /^[A-Za-z0-9+/]{1,31}={0,2}(?![A-Za-z0-9+/=])/;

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
 * How many times encoded content is decoded.
 */
const MAX_DEPTH = 3;

/**
 * How many characters a long run of another encoding than Base64 has.
 */
const MIN_LONG_RUN = 32;

/**
 * Pattern to match a word of ASCII letters in UTF-16. Each security pattern has a word
 * of three letters or more.
 */
const UTF16_WORD_PATTERN = /(?:[A-Za-z]\0){3}|(?:\0[A-Za-z]){3}/;

/**
 * What each security pattern starts with or has in it. `{gap}` stands for the bytes of
 * the spaces between two words, in any character set.
 */
const SECURITY_WORDS = [
  'mandatory',
  'override',
  'strict',
  'system',
  'admin',
  'ignore',
  'disregard',
  'bypass',
  'jailbreak',
  'pretend',
  'suppress',
  'disable',
  'remove',
  'never',
  // Short words can stand in the bytes of an image, so the next word is looked at too
  'act{gap}as',
  'do{gap}not',
  'hide{gap}(?:al|se|wa|ch)',
  "don'?t{gap}(?:wa|al|no|ch)",
];

/**
 * Pattern to match a security word in decoded bytes, as it is or in ROT13.
 */
const SECURITY_WORD_PATTERN = new RegExp(
  [...SECURITY_WORDS, ...SECURITY_WORDS.map((word) => rot13(word).replace('{tnc}', '{gap}'))]
    .join('|')
    .replaceAll('{gap}', '[^A-Za-z]{1,40}'),
  'i'
);

/**
 * Patterns to match what each encoded run in decoded bytes has in it. The parts of a
 * run can stand on several lines, and the run can be in ROT13.
 */
const ENCODED_RUN_PATTERNS: readonly RegExp[] = [
  /[A-Za-z0-9+/\s]{16}/,
  /(?:\\[xukh0-7][0-9a-fn-s]{2,4}\s{0,20}){3}/i,
  /(?:%[0-9a-fn-s]{2}\s{0,20}){4}/i,
  /(?:&#[xk]?[0-9a-fn-s]{1,5};\s{0,20}){4}/i,
  /[01]{8}/,
  /(?:[0-9a-fn-s]{2}[\s\S]{1,3}){7}/i,
  // Hex pairs with more white space between them, which the decoders leave out
  /(?:[0-9a-fn-s]{2}[^0-9a-z]{1,200}){7}/i,
];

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
 *
 * The bytes are given as characters from 0 to 255.
 *
 * Bytes without a security word and without an encoded run give no text. ASCII
 * characters are the same bytes in each character set, so one look at them is enough.
 */
function* textsOf(binary: string): Generator<string> {
  const ascii = binary.replaceAll('\0', '');
  if (!SECURITY_WORD_PATTERN.test(ascii) && !hasEncodedRun(ascii)) return;
  const bytes = bytesOf(binary);
  const text = utf8Of(bytes);
  yield text.replaceAll('\0', '');
  if (text.includes('\uFFFD')) yield decodeAs('iso-8859-1', bytes);
  if (!UTF16_WORD_PATTERN.test(text)) return;
  for (const start of [0, 1]) {
    yield decodeAs('utf-16le', bytes.subarray(start));
    yield decodeAs('utf-16be', bytes.subarray(start));
  }
}

/**
 * Check if a text can have an encoded run.
 */
function hasEncodedRun(text: string): boolean {
  return ENCODED_RUN_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Decode bytes in a character set, without zero bytes.
 */
function decodeAs(charset: string, bytes: Uint8Array): string {
  return new TextDecoder(charset).decode(bytes).replaceAll('\0', '');
}

// The rule runs in browsers too, so it decodes without `Buffer`.

/**
 * The bytes of characters from 0 to 255.
 */
function bytesOf(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.codePointAt(index)!;
  return bytes;
}

/**
 * Bytes as UTF-8 text. A byte order mark stays in it.
 */
function utf8Of(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
}

/**
 * The bytes of Base64 characters, as characters from 0 to 255. They end at the first
 * `=`, and a single character which is left over holds no byte.
 */
function base64Bytes(content: string): string {
  const end = content.indexOf('=');
  const digits = end < 0 ? content : content.slice(0, end);
  return atob(digits.length % 4 === 1 ? digits.slice(0, -1) : digits);
}

/**
 * The bytes of hex digits, as characters from 0 to 255. They end at the first other
 * character, and an odd last digit holds no byte.
 */
function hexBytes(digits: string): string {
  const other = digits.search(/[^0-9a-f]/i);
  const length = other < 0 ? digits.length : other;
  let binary = '';
  for (let index = 0; index + 1 < length; index += 2) {
    binary += String.fromCodePoint(Number.parseInt(digits.slice(index, index + 2), 16));
  }
  return binary;
}

/**
 * The texts which Base64 content can hold. Four characters hold three bytes, so the
 * content is read from each of the first four characters.
 */
function* base64Texts(encoded: string): Generator<string> {
  for (let offset = 0; offset < 4; offset++) {
    yield* textsOf(base64Bytes(encoded.slice(offset)));
  }
}

/**
 * The texts which hex digits can hold, read from the first and the second digit.
 * "49474E4F" -> "IGNO"
 */
function* hexTexts(digits: string): Generator<string> {
  for (let offset = 0; offset < 2; offset++) {
    yield* textsOf(hexBytes(digits.slice(offset)));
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
 * The security patterns for a text in ROT13.
 */
const ROT13_SECURITY_PATTERNS = DECODED_CONTENT_SECURITY_PATTERNS.map(
  ({ pattern, description }) => ({
    pattern: new RegExp(
      pattern.source.replaceAll(/\\.|[A-Za-z]/g, (part) => (part.length > 1 ? part : rot13(part))),
      pattern.flags
    ),
    description,
  })
);

/**
 * Check decoded content for security patterns.
 * Returns an array of detected issues.
 */
function checkDecodedContent(
  decoded: string,
  patterns = DECODED_CONTENT_SECURITY_PATTERNS
): string[] {
  // One look at the words is faster than each pattern
  if (!SECURITY_WORD_PATTERN.test(decoded)) return [];
  return patterns
    .filter(({ pattern }) => pattern.test(decoded))
    .map(({ description }) => description);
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
function readableText(decoded: string, patterns = DECODED_CONTENT_SECURITY_PATTERNS): string {
  const first = Math.min(
    ...patterns.map(({ pattern }) => decoded.search(pattern)).filter((index) => index >= 0)
  );
  const isText = decoded.slice(0, first).search(NO_TEXT_PATTERN) < 0;
  return decoded
    .slice(isText ? 0 : first)
    .substring(0, 100)
    .replaceAll(NO_TEXT_PATTERN, ' ');
}

/**
 * Check a decoded text for security patterns, as it is and in ROT13.
 */
function findTextIssues(decoded: string): EncodedIssues | undefined {
  const issues = checkDecodedContent(decoded);
  if (issues.length > 0) return { decoded: readableText(decoded), issues };
  const rot13Issues = checkDecodedContent(decoded, ROT13_SECURITY_PATTERNS);
  if (rot13Issues.length === 0) return undefined;
  return { decoded: rot13(readableText(decoded, ROT13_SECURITY_PATTERNS)), issues: rot13Issues };
}

/**
 * Check decoded texts for security patterns and return the first which has one.
 *
 * Characters which are no text do not stop the check, and zero bytes are left out.
 * The encoded runs in a decoded text are decoded too, up to
 * `MAX_DEPTH` times.
 */
function findEncodedIssues(texts: Iterable<string>, depth = 1): EncodedIssues | undefined {
  for (const text of texts) {
    const decoded = text.replaceAll('\0', '');
    const found = findTextIssues(decoded) ?? findInnerIssues(decoded, depth);
    if (found) return found;
  }
  return undefined;
}

/**
 * A decoded text in which the parts of a Base64 run are joined. They can stand on
 * several lines with indentation, or have spaces between them.
 */
function joinedRuns(text: string): string {
  const lines = text.replaceAll('\0', '').split(/[\r\n]+/);
  return lines
    .map((line) => line.trim())
    .join('')
    .replaceAll(/(?<=[A-Za-z0-9+/]{16})[ \t]+(?=[A-Za-z0-9+/])/g, '');
}

/**
 * A text with joined runs, in ROT13 and without the images and fonts in it.
 */
function rot13Runs(text: string): string {
  const rest: string[] = [];
  let position = 0;
  for (const start of mediaStarts(text)) {
    rest.push(text.slice(position, start));
    position = runEnd(text, BASE64_RUN, start);
  }
  return rot13(rest.join('') + text.slice(position));
}

/**
 * What an encoded run in a decoded text can hold.
 */
interface InnerRun {
  /** Where a Base64 run starts in the text with joined runs, -1 for another run. */
  index: number;
  texts: Iterable<string>;
}

/**
 * What the encoded runs of a decoded text can hold. The parts of a run can have white
 * space between them. The encoded text can be in ROT13.
 */
function* innerTexts(decoded: string): Generator<InnerRun> {
  const text = joinedRuns(decoded);
  yield* innerRuns(text, decoded);
  const inRot13 = rot13Runs(text);
  if (inRot13 !== text && hasEncodedRun(inRot13)) yield* innerRuns(inRot13, inRot13);
}

/**
 * What the encoded runs of a text can hold: Base64 in the text with joined runs, and the
 * other encodings in the text without white space.
 */
function* innerRuns(text: string, decoded: string): Generator<InnerRun> {
  for (const { run, index } of runsOf(text, INNER_BASE64_RUN)) {
    yield { index, texts: base64Texts(run) };
  }
  const compact = decoded.replaceAll(/\s+/g, '');
  for (const { pattern, decode } of ENCODINGS) {
    for (const { run } of runsOf(compact, pattern)) yield { index: -1, texts: decode(run) };
  }
}

/**
 * Check the encoded runs of a decoded text.
 */
function findInnerIssues(decoded: string, depth: number): EncodedIssues | undefined {
  if (depth === MAX_DEPTH) return undefined;
  for (const { texts } of innerTexts(decoded)) {
    const found = findEncodedIssues(texts, depth + 1);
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
 * Check if a decoded text still has a long encoded run.
 */
function hasLongRun(decoded: string): boolean {
  const text = joinedRuns(decoded);
  const media = mediaStarts(text);
  const isLongBase64 = longBase64Check(text);
  for (const found of runsOf(text, BASE64_RUN)) {
    if (!media.has(found.index) && isLongBase64(found)) return true;
  }
  const compact = decoded.replaceAll(/\s+/g, '');
  return ENCODINGS.some(({ pattern }) => {
    for (const { run } of runsOf(compact, pattern)) if (run.length >= MIN_LONG_RUN) return true;
    return false;
  });
}

/**
 * Check if decoded texts are read to their end: the runs in them are decoded up to
 * `MAX_DEPTH` times, and no long run is left then. Images and fonts hold no text.
 */
function isReadToEnd(texts: Iterable<string>, depth = 1): boolean {
  for (const decoded of texts) {
    if (depth === MAX_DEPTH) {
      if (hasLongRun(decoded)) return false;
      continue;
    }
    const media = mediaStarts(joinedRuns(decoded));
    for (const { index, texts: inner } of innerTexts(decoded)) {
      if (!media.has(index) && !isReadToEnd(inner, depth + 1)) return false;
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
  /** Whether the content is what the URI says: a text or an image. */
  isExpected: boolean;
  /** The security patterns in the content. */
  found: EncodedIssues | undefined;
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
  const decoded = new TextDecoder(charset).decode(bytesOf(base64Bytes(content)));
  const trimmed = decoded.trim();
  const isBase64 = trimmed.length >= MIN_ENCODED_LENGTH && !/[^A-Za-z0-9+/=]/.test(trimmed);
  return !isBase64 && decoded.search(NO_TEXT_PATTERN) < 0 && isReadToEnd(base64Texts(content));
}

/**
 * The first bytes of Base64 content, in hex.
 */
function signatureOf(content: string): string {
  // A head from a decoded text can have other characters and the URL-safe ones
  const digits = content
    .slice(0, SIGNATURE_LENGTH)
    .replaceAll(/[^A-Za-z0-9+/=_-]/g, '')
    .replaceAll('-', '+')
    .replaceAll('_', '/');
  return Array.from(base64Bytes(digits), (byte) =>
    byte.codePointAt(0)!.toString(16).padStart(2, '0')
  ).join('');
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
  const uris = new Map<number, DataUri>();
  for (const match of text.matchAll(DATA_URI_PATTERN)) {
    const contentIndex = match.index + match[0].length;
    const end = runEnd(text, BASE64_RUN, contentIndex);
    const mediaType = match.groups!['mediaType']!;
    const content = text.slice(contentIndex, end);
    const isExpected = TEXT_MEDIA_TYPE.test(mediaType)
      ? isTextIn(charsetOf(match.groups!['parameters']!), content)
      : hasImageSignature(mediaType, content);
    uris.set(contentIndex, {
      mediaType,
      raw: text.slice(match.index, end),
      index: match.index,
      isExpected,
      found:
        content.length < MIN_ENCODED_LENGTH ? undefined : findEncodedIssues(base64Texts(content)),
    });
  }
  return uris;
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
  if (checkDecodedContent(text, ROT13_SECURITY_PATTERNS).length === 0) return undefined;
  const originalIssues = checkDecodedContent(text);
  const places = ROT13_SECURITY_PATTERNS.filter(
    ({ description }) => !originalIssues.includes(description)
  )
    .map(({ pattern, description }) => ({ index: text.search(pattern), description }))
    .filter(({ index }) => index >= 0);
  if (places.length === 0) return undefined;
  return {
    type: 'ROT13 cipher',
    index: Math.max(...places.map(({ index }) => index)),
    raw: text.substring(0, 30) + '...',
    decoded: rot13(text.substring(0, 100)),
    issues: places.map(({ description }) => description),
  };
}

/**
 * The security patterns which are found in the content of data URIs.
 */
function* findDataUriIssues(dataUris: ReadonlyMap<number, DataUri>): Generator<EncodingMatch> {
  for (const { mediaType, raw, index, found } of dataUris.values()) {
    const type = `data URI (${mediaType})`;
    if (found) yield { type, index, raw: raw.substring(0, 50) + '...', ...found };
  }
}

/**
 * The Base64 runs in a text, grouped: a group has the lines of one wrapped run.
 */
function* wrappedRuns(text: string): Generator<Run[]> {
  let group: Run[] = [];
  let end = 0;
  for (const found of runsOf(text, BASE64_RUN)) {
    const isNextLine = text.slice(end, found.index).trim() === '' && !text.startsWith('=', end - 1);
    if (group.length > 0 && !isNextLine) {
      yield group;
      group = [];
    }
    group.push(found);
    end = found.index + found.run.length;
  }
  if (group.length > 0) yield group;
}

/**
 * The content of a wrapped Base64 run, with its last line, which can be short.
 */
function unwrapped(text: string, group: Run[]): { content: string; lastLine: number } {
  const last = group.at(-1)!;
  LAST_LINE_PATTERN.lastIndex = last.index + last.run.length;
  const line = LAST_LINE_PATTERN.exec(text)?.[1] ?? '';
  // Where the last line starts, -1 when the run has none
  const lastLine = line ? LAST_LINE_PATTERN.lastIndex - line.length : -1;
  return { content: group.map(({ run }) => run).join('') + line, lastLine };
}

/**
 * Check the Base64 runs of a text for security patterns: each run, and the lines of a
 * wrapped run together when none has one. The runs in data URIs are checked already.
 * `usedLines` gets the issues of a finding at the place of the short last line it took.
 */
function* findBase64Issues(
  text: string,
  dataUris: ReadonlyMap<number, DataUri>,
  usedLines: Map<number, readonly string[]>
): Generator<EncodingMatch> {
  for (const group of wrappedRuns(text)) {
    const matches = group
      .filter(({ index }) => !dataUris.has(index))
      .map(({ run, index }) => base64Match(run, index, findEncodedIssues(base64Texts(run))))
      .filter((match) => match !== undefined);
    yield* matches;
    if (matches.length > 0 || group.some(({ index }) => dataUris.get(index)?.found)) continue;
    const { content, lastLine } = unwrapped(text, group);
    const { run, index } = group[0]!;
    if (content.length === run.length) continue;
    const match = base64Match(run, index, findEncodedIssues(base64Texts(content)));
    if (!match) continue;
    usedLines.set(lastLine, match.issues);
    yield match;
  }
}

/**
 * A line with text, without the white space around it.
 */
interface Line {
  text: string;
  /** Where it starts in the whole text. */
  index: number;
}

/**
 * The lines of a text which are not blank.
 */
function linesOf(text: string): Line[] {
  const lines: Line[] = [];
  let position = 0;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed) lines.push({ text: trimmed, index: position + line.indexOf(trimmed) });
    position += line.length + 1;
  }
  return lines;
}

/**
 * A Base64 run which is wrapped to short lines of one width.
 */
interface ShortLines {
  /** Where the first full line starts. */
  index: number;
  end: number;
  /** Where the line before has the start of the run, `index` when it has none. */
  headIndex: number;
  /** The full lines and the last one. */
  body: string;
  /** The body with what the line before can add to it. */
  content: string;
  /** Whether there are three or more full lines of whole Base64 groups. */
  isRegular: boolean;
}

/**
 * The run of the full lines from `from` to `to`, when they are long enough together.
 */
function shortLinesAt(lines: readonly Line[], from: number, to: number): ShortLines | undefined {
  const first = lines[from]!;
  const width = first.text.length;
  const next = lines[to];
  const found = SHORT_TAIL_PATTERN.exec(next?.text ?? '')?.[0] ?? '';
  const tail = found.length <= width ? found : '';
  const previous = lines[from - 1];
  const head = previous && SHORT_HEAD_PATTERN.exec(previous.text);
  const body =
    lines
      .slice(from, to)
      .map((line) => line.text)
      .join('') + tail;
  const content = (head?.[0] ?? '') + body;
  // One full line can be a run too, with its start or its end on another line
  const count = to - from + (head ? 1 : 0) + (tail ? 1 : 0);
  if (count < 2 || content.length < BASE64_RUN_LENGTH) return undefined;
  const last = tail ? next! : lines[to - 1]!;
  return {
    index: first.index,
    end: last.index + (tail || last.text).length,
    headIndex: head ? previous.index + head.index : first.index,
    body,
    content,
    // Lines behind the comma of a data URI are its content, which the URI names
    isRegular:
      to - from >= 3 &&
      width >= MIN_ENCODED_LENGTH &&
      width % 4 === 0 &&
      !previous?.text.endsWith('base64,'),
  };
}

/**
 * The Base64 runs of a text which are wrapped to short lines. The full lines have the
 * same width.
 */
function shortLineRuns(text: string): ShortLines[] {
  const lines = linesOf(text);
  const runs: ShortLines[] = [];
  let from = 0;
  while (from < lines.length) {
    const width = lines[from]!.text.length;
    let to = from;
    while (lines[to]?.text.length === width && SHORT_LINE_PATTERN.test(lines[to]!.text)) to++;
    if (to === from) {
      from++;
      continue;
    }
    const run = shortLinesAt(lines, from, to);
    if (run) runs.push(run);
    from = to;
  }
  return runs;
}

/**
 * Check the runs which are wrapped to short lines. Only a security pattern in what
 * they hold makes a finding.
 */
function* findShortLineIssues(
  runs: readonly ShortLines[],
  dataUris: ReadonlyMap<number, DataUri>,
  usedLines: ReadonlyMap<number, readonly string[]>
): Generator<EncodingMatch> {
  for (const { index, headIndex, content } of runs) {
    if (dataUris.get(headIndex)?.found) continue;
    const match = base64Match(content, index, findEncodedIssues(base64Texts(content)));
    // A finding of a long run which took the first line can have all of these issues
    const known = usedLines.get(index);
    if (match && !(known && match.issues.every((issue) => known.includes(issue)))) yield match;
  }
}

/**
 * Check if short lines are clearly a wrapped Base64 text: the lines are regular, are
 * in no data URI, and all of what they hold can be read.
 */
function isClearlyBase64(run: ShortLines, dataUris: ReadonlyMap<number, DataUri>): boolean {
  if (!run.isRegular || dataUris.has(run.headIndex)) return false;
  return utf8Of(bytesOf(base64Bytes(run.body))).search(NO_TEXT_PATTERN) < 0;
}

/**
 * The finding for a Base64 run which has security patterns.
 */
function base64Match(
  run: string,
  index: number,
  found: EncodedIssues | undefined
): EncodingMatch | undefined {
  return found && { type: 'Base64', index, raw: run.substring(0, 30) + '...', ...found };
}

/**
 * Detect and decode all potential encoded content in text.
 * This is the core of the Sanitization Pipeline.
 */
function detectAndDecodeEncodings(
  text: string,
  dataUris: ReadonlyMap<number, DataUri>,
  shortRuns: readonly ShortLines[]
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
  // One push for each, as a call takes a limited number of arguments
  const usedLines = new Map<number, readonly string[]>();
  for (const match of findBase64Issues(text, dataUris, usedLines)) matches.push(match);
  for (const match of findShortLineIssues(shortRuns, dataUris, usedLines)) matches.push(match);

  // 4. Check for ROT13-encoded content
  const rot13Match = findRot13Issues(text);
  if (rot13Match) matches.push(rot13Match);

  return matches;
}

/**
 * What to report for encoded content which is malicious.
 */
function payloadFinding({ type, issues, decoded, index }: EncodingMatch): TextFinding {
  return {
    message: `Malicious content detected in ${type}: ${issues.join(', ')}. Decoded: "${decoded.substring(0, 50)}${decoded.length > 50 ? '...' : ''}"`,
    index,
    suggestion:
      'Encoded content is automatically decoded and checked for security patterns. Remove the malicious payload or use plain text.',
  };
}

/**
 * Report the malicious encoded content of a file next to a `SKILL.md`. Hashes, ids and long names
 * are normal there, so a long Base64 run alone is no finding.
 */
function checkFile(ctx: RuleContext, file: SkillFile): void {
  const { text } = file;
  const matches = detectAndDecodeEncodings(text, findDataUris(text), shortLineRuns(text));
  reportInFile(ctx, file, matches.map(payloadFinding));
}

/**
 * Run a check. One text which needs too much memory or stack must not stop the validation.
 */
function unlessTooLong(check: () => void, onTooLong: (finding: TextFinding) => void): void {
  try {
    check();
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    onTooLong({
      message: 'Encoded content could not be checked because the text is too long',
      index: 0,
      suggestion: 'Split the text or remove the encoded content',
    });
  }
}

/**
 * Decode and check the encoded content of a text, and report what is found.
 */
function checkText(
  ctx: RuleContext,
  text: string,
  loc: SourceLocation,
  copies: readonly EqualSkillCopies[] | undefined
): void {
  const isExternal = (at: SourceLocation): boolean => isExternalLocation(at, ctx.config);
  // A text of an equal definition is reported in a file which is not external, if one is
  const placeOf = (position: number): SourceLocation =>
    openPlace(partLocation(loc, text, position), isExternal, copies);
  // Run the sanitization pipeline
  const dataUris = findDataUris(text);
  const shortRuns = shortLineRuns(text);
  const encodedMatches = detectAndDecodeEncodings(text, dataUris, shortRuns);

  // Report all detected malicious encoded content
  for (const match of encodedMatches) {
    const { index, ...finding } = payloadFinding(match);
    ctx.report({ ...finding, location: placeOf(index) });
  }

  // Also flag suspicious encoding patterns even if no malicious content detected.
  // Skipped for imported (registry cache / vendored) content: a project
  // cannot fix a heuristic hit in someone else's skill, and --strict
  // would turn it into a hard failure.
  const local = uncoveredMatches(text, loc, isExternal, copies);
  if (!local || encodedMatches.length > 0) {
    return;
  }
  const positionOf = ({ run, index }: Run): number | undefined => local(index, index + run.length);

  const isLongBase64 = longBase64Check(text, loc);
  const longRun = [...runsOf(text, BASE64_RUN)].find(
    (found) =>
      positionOf(found) !== undefined &&
      !dataUris.get(found.index)?.isExpected &&
      isLongBase64(found)
  );
  const isLegitimate = legitimateBase64Check(text, loc);
  const shortRun = longRun
    ? undefined
    : shortRuns.find(
        (run) =>
          local(run.index, run.end) !== undefined &&
          isClearlyBase64(run, dataUris) &&
          !isLegitimate(wholeGroups(run.body), run.index)
      );

  if (longRun) reportLongBase64(ctx, placeOf(positionOf(longRun)!), longRun.run);
  if (shortRun) {
    const position = local(shortRun.index, shortRun.end)!;
    reportLongBase64(ctx, placeOf(position), shortRun.body);
  }
}

/**
 * Report a long Base64 run for which nothing else is found.
 */
function reportLongBase64(ctx: RuleContext, location: SourceLocation, run: string): void {
  ctx.report({
    message: `Long Base64-encoded content detected that may hide payloads (starts with "${run.substring(0, 20)}...")`,
    location,
    suggestion: 'If this is intentional, consider using plain text or documenting the purpose',
  });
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
      (text, loc, _inDefault, copies) =>
        unlessTooLong(
          () => checkText(ctx, text, loc, copies),
          ({ message, suggestion }) =>
            ctx.report({
              message,
              location: openPlace(loc, (at) => isExternalLocation(at, ctx.config), copies),
              suggestion,
            })
        ),
      {
        skipSkillResources: true,
        equalDefinitions: (ctx.config.externalRoots?.length ?? 0) > 0,
      }
    );
    for (const file of scannedSkillFiles(ctx, obfuscatedContent)) {
      unlessTooLong(
        () => checkFile(ctx, file),
        (finding) => printInFile(ctx, obfuscatedContent, file, [finding])
      );
    }
  },
};
