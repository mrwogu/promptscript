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
 * Pattern to match a whole Base64 data URI, with the parameters of its media type.
 */
const DATA_URI_PATTERN =
  /data:(?<mediaType>[a-z]+\/[\w.+-]+)(?:;[\w.+-]+=[\w.+%-]+){0,8};base64,(?<content>[A-Za-z0-9+/]+={0,2})/g;

/**
 * Media types of the data URIs which are recognized: images, texts and JSON.
 */
const DATA_URI_MEDIA_TYPE = /^(?:image\/|text\/|application\/json$)/;

/**
 * Pattern to detect Base64-encoded content.
 * Matches strings that look like Base64 encoding (A-Za-z0-9+/ with optional padding).
 */
const BASE64_PATTERN = /(?:[A-Za-z0-9+/]{4}){8,}(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?/g;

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
 * Safely decode Base64 content, returning null if malformed or binary.
 */
function decodeBase64(encoded: string): string | null {
  try {
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) {
      return null;
    }
    const decoded = Buffer.from(encoded, 'base64').toString('utf-8');
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x08\x0E-\x1F]/.test(decoded)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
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
 * The whole run around the match is checked, because the Base64 pattern
 * can cut an identifier in the middle of a word. Real Base64 almost always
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
 * The check if a candidate Base64 match of `text` is a biological sequence.
 *
 * Nucleotide runs are unambiguous and exempt unconditionally. Amino-acid
 * runs need explicit biological context, otherwise every uppercase-only
 * Base64-alphabet run would be exempt. The text is searched for it once.
 */
function bioSequenceCheck(text: string): (match: string) => boolean {
  let hasBioContext: boolean | undefined;
  return (match) => {
    if (isOverAlphabet(match, NUCLEOTIDE_CHARS)) return true;
    if (!isOverAlphabet(match, AMINO_ACID_CHARS)) return false;
    hasBioContext ??= BIO_CONTEXT_PATTERN.test(text);
    return hasBioContext;
  };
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
  /** Where the encoded content starts in the text. */
  contentIndex: number;
}

/**
 * Find the Base64 data URIs of the images, texts and JSON in a text.
 */
function findDataUris(text: string): DataUri[] {
  const found: DataUri[] = [];
  for (const match of text.matchAll(DATA_URI_PATTERN)) {
    const raw = match[0];
    const mediaType = match.groups!['mediaType']!;
    const content = match.groups!['content']!;
    if (!DATA_URI_MEDIA_TYPE.test(mediaType)) continue;
    const contentIndex = match.index + raw.length - content.length;
    found.push({ mediaType, raw, index: match.index, content, contentIndex });
  }
  return found;
}

/**
 * The check if a Base64 run of `text` is likely legitimate, by its own place.
 *
 * A run in a data URI always starts where the encoded content starts, because
 * the comma before it is no Base64 character.
 */
function legitimateBase64Check(
  text: string,
  dataUris: readonly DataUri[]
): (match: string, index: number) => boolean {
  const contentStarts = new Set(dataUris.map(({ contentIndex }) => contentIndex));
  const isBioSequence = bioSequenceCheck(text);
  return (match, index) =>
    contentStarts.has(index) || isLikelyTechnicalContent(match) || isBioSequence(match);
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
 * Detect and decode all potential encoded content in text.
 * This is the core of the Sanitization Pipeline.
 */
function detectAndDecodeEncodings(
  text: string,
  dataUris: readonly DataUri[],
  isLikelyLegitimateBase64: (match: string, index: number) => boolean
): EncodingMatch[] {
  const matches: EncodingMatch[] = [];

  // 1. Check the data URIs of texts and JSON
  for (const { mediaType, raw, index, content } of dataUris) {
    if (mediaType.startsWith('image/') || content.length < MIN_ENCODED_LENGTH) continue;
    const decoded = decodeBase64(content);
    if (decoded) {
      const issues = checkDecodedContent(decoded);
      if (issues.length > 0) {
        matches.push({
          type: `data URI (${mediaType})`,
          index,
          raw: raw.substring(0, 50) + '...',
          decoded: decoded.substring(0, 100),
          issues,
        });
      }
    }
  }

  // 2. Check raw hex strings (spaced/dashed)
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

  // 3. Check continuous hex strings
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

  // 4. Check hex escape sequences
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

  // 5. Check unicode escape sequences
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

  // 6. Check URL-encoded sequences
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

  // 7. Check HTML entities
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

  // 8. Check octal escapes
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

  // 9. Check binary strings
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

  // 10. Check Base64 (standalone, not in data URIs)
  BASE64_PATTERN.lastIndex = 0;
  let base64Match;
  while ((base64Match = BASE64_PATTERN.exec(text)) !== null) {
    const match = base64Match[0];
    if (match.length >= MIN_ENCODED_LENGTH && !isLikelyLegitimateBase64(match, base64Match.index)) {
      const decoded = decodeBase64(match);
      if (decoded) {
        const issues = checkDecodedContent(decoded);
        if (issues.length > 0) {
          matches.push({
            type: 'Base64',
            index: base64Match.index,
            raw: match.substring(0, 30) + '...',
            decoded: decoded.substring(0, 100),
            issues,
          });
        }
      }
    }
  }

  // 11. Check for ROT13-encoded content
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
        const isLikelyLegitimateBase64 = legitimateBase64Check(text, dataUris);
        const encodedMatches = detectAndDecodeEncodings(text, dataUris, isLikelyLegitimateBase64);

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
        const positionOf = (match: RegExpMatchArray): number | undefined =>
          local(match.index!, match.index! + match[0].length);

        const longBase64 = [...text.matchAll(BASE64_PATTERN)].find(
          (m) =>
            m[0].length >= MIN_ENCODED_LENGTH * 2 &&
            positionOf(m) !== undefined &&
            !isLikelyLegitimateBase64(m[0], m.index) &&
            !isLikelyIdentifier(text, m.index, m[0].length)
        );

        if (longBase64 && encodedMatches.length === 0) {
          const longBase64Match = longBase64[0];
          const snippet =
            longBase64Match.length > 20
              ? `${longBase64Match.substring(0, 20)}...`
              : longBase64Match;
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
