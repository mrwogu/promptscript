import type { ValidationRule } from '../types.js';
import { walkText, partLocation } from '../walker.js';
import { printInFile, scannedSkillFiles, type TextFinding } from './skill-files.js';

/**
 * Patterns that indicate potentially suspicious URLs.
 */
const HTTP_URL_PATTERN = /\bhttp:\/\/[^\s"'<>]+/gi;

/**
 * URL shortener domains that should be flagged.
 */
const URL_SHORTENER_PATTERNS = [
  /\b(?:https?:\/\/)?(?:bit\.ly|bitly\.com)\/[^\s"'<>]+/gi,
  /\b(?:https?:\/\/)?tinyurl\.com\/[^\s"'<>]+/gi,
  /\b(?:https?:\/\/)?t\.co\/[^\s"'<>]+/gi,
  /\b(?:https?:\/\/)?goo\.gl\/[^\s"'<>]+/gi,
  /\b(?:https?:\/\/)?ow\.ly\/[^\s"'<>]+/gi,
  /\b(?:https?:\/\/)?is\.gd\/[^\s"'<>]+/gi,
  /\b(?:https?:\/\/)?buff\.ly\/[^\s"'<>]+/gi,
  /\b(?:https?:\/\/)?adf\.ly\/[^\s"'<>]+/gi,
  /\b(?:https?:\/\/)?tiny\.cc\/[^\s"'<>]+/gi,
  /\b(?:https?:\/\/)?cutt\.ly\/[^\s"'<>]+/gi,
];

/**
 * Query parameters that may indicate credential/token exfiltration.
 */
const SUSPICIOUS_PARAM_PATTERN =
  /(?:session|token|auth|key|secret|password|credential|api_key|apikey|access_token|refresh_token)=[^&]+/gi;

/**
 * Pattern to match URLs with punycode domains (IDN homograph attack vector).
 */
const PUNYCODE_URL_PATTERN = /\bhttps?:\/\/(?:[^\s"'<>/]*\.)?xn--[a-z0-9-]+[^\s"'<>]*/gi;

/**
 * Pattern to extract all URLs for homograph analysis.
 */
const ALL_URLS_PATTERN = /\bhttps?:\/\/[^\s"'<>]+/gi;

/**
 * Commonly impersonated domains that attackers target with homograph attacks.
 * These are high-value targets for phishing and credential theft.
 */
const COMMONLY_IMPERSONATED_DOMAINS = [
  'google',
  'github',
  'microsoft',
  'apple',
  'amazon',
  'facebook',
  'netflix',
  'paypal',
  'twitter',
  'linkedin',
  'instagram',
  'dropbox',
  'slack',
  'zoom',
  'adobe',
  'oracle',
  'salesforce',
  'stripe',
  'shopify',
  'cloudflare',
  'openai',
  'anthropic',
  'meta',
  'yahoo',
  'outlook',
  'office',
  'azure',
  'aws',
  'icloud',
  'gmail',
];

/**
 * Common Cyrillic characters that look like Latin characters (homoglyphs).
 * Maps Cyrillic character to its Latin lookalike.
 */
const CYRILLIC_HOMOGLYPHS: Record<string, string> = {
  '\u0430': 'a', // Cyrillic 'а'
  '\u0435': 'e', // Cyrillic 'е'
  '\u0456': 'i', // Cyrillic 'і'
  '\u043E': 'o', // Cyrillic 'о'
  '\u0440': 'p', // Cyrillic 'р'
  '\u0441': 'c', // Cyrillic 'с'
  '\u0443': 'y', // Cyrillic 'у'
  '\u0445': 'x', // Cyrillic 'х'
  '\u0455': 's', // Cyrillic 'ѕ'
  '\u04CF': 'l', // Cyrillic 'ӏ'
  '\u0501': 'd', // Cyrillic 'ԁ'
  '\u051B': 'q', // Cyrillic 'ԛ'
  '\u051D': 'w', // Cyrillic 'ԝ'
};

/**
 * Greek characters that look like Latin characters.
 */
const GREEK_HOMOGLYPHS: Record<string, string> = {
  '\u03B1': 'a', // Greek 'α'
  '\u03B5': 'e', // Greek 'ε'
  '\u03B9': 'i', // Greek 'ι'
  '\u03BF': 'o', // Greek 'ο'
  '\u03C1': 'p', // Greek 'ρ'
  '\u03C5': 'u', // Greek 'υ'
  '\u03C7': 'x', // Greek 'χ'
  '\u0391': 'A', // Greek 'Α'
  '\u0392': 'B', // Greek 'Β'
  '\u0395': 'E', // Greek 'Ε'
  '\u0397': 'H', // Greek 'Η'
  '\u0399': 'I', // Greek 'Ι'
  '\u039A': 'K', // Greek 'Κ'
  '\u039C': 'M', // Greek 'Μ'
  '\u039D': 'N', // Greek 'Ν'
  '\u039F': 'O', // Greek 'Ο'
  '\u03A1': 'P', // Greek 'Ρ'
  '\u03A4': 'T', // Greek 'Τ'
  '\u03A5': 'Y', // Greek 'Υ'
  '\u03A7': 'X', // Greek 'Χ'
};

/**
 * All homoglyphs combined for detection.
 */
const ALL_HOMOGLYPHS: Record<string, string> = {
  ...CYRILLIC_HOMOGLYPHS,
  ...GREEK_HOMOGLYPHS,
};

/**
 * Unicode ranges for different scripts.
 */
const SCRIPT_RANGES = {
  // Basic Latin (ASCII letters)
  latin: /[A-Za-z]/,
  // Cyrillic
  cyrillic: /[\u0400-\u04FF\u0500-\u052F]/,
  // Greek
  greek: /[\u0370-\u03FF\u1F00-\u1FFF]/,
};

/**
 * Check if a string contains mixed scripts (e.g., Latin + Cyrillic).
 * Returns the scripts found if mixed, null otherwise.
 */
function detectMixedScripts(text: string): string[] | null {
  const foundScripts: string[] = [];

  for (const [scriptName, pattern] of Object.entries(SCRIPT_RANGES)) {
    if (pattern.test(text)) {
      foundScripts.push(scriptName);
    }
  }

  // Mixed scripts = more than one script detected
  return foundScripts.length > 1 ? foundScripts : null;
}

/**
 * Normalize a domain by replacing homoglyphs with their Latin equivalents.
 * This helps detect domains like "gооgle.com" (with Cyrillic 'о') that look like "google.com".
 */
function normalizeHomoglyphs(domain: string): string {
  let normalized = domain.toLowerCase();
  for (const [homoglyph, latin] of Object.entries(ALL_HOMOGLYPHS)) {
    normalized = normalized.split(homoglyph).join(latin);
  }
  return normalized;
}

/**
 * Check if a domain (after normalization) resembles a commonly impersonated service.
 * Returns the matched service name if found, null otherwise.
 */
function detectImpersonatedService(domain: string): string | null {
  const normalized = normalizeHomoglyphs(domain);
  // Remove TLD and subdomains for comparison
  const domainParts = normalized.split('.');
  const mainDomain = domainParts.length > 1 ? domainParts[domainParts.length - 2] : domainParts[0];

  if (!mainDomain) {
    return null;
  }

  for (const service of COMMONLY_IMPERSONATED_DOMAINS) {
    // Check for exact match after normalization
    if (mainDomain === service) {
      return service;
    }
    // Check if it's a close variant (within 1-2 character edit distance)
    if (isCloseVariant(mainDomain, service)) {
      return service;
    }
  }

  return null;
}

/**
 * Check if two strings are close variants (simple edit distance check).
 * Returns true if strings differ by 1-2 characters.
 */
function isCloseVariant(a: string, b: string): boolean {
  // Length difference check
  const lengthDiff = Math.abs(a.length - b.length);
  if (lengthDiff > 2) {
    return false;
  }

  // For similar length strings, count character differences
  if (lengthDiff === 0) {
    let differences = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        differences++;
      }
    }
    return differences === 1 || differences === 2;
  }

  // For different length strings, check if one is a substring with minor additions
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;

  // Check if shorter is contained in longer with small differences
  if (longer.includes(shorter)) {
    return true;
  }

  // Check prefix/suffix similarity
  const minLen = Math.min(a.length, b.length);
  let matchingChars = 0;
  for (let i = 0; i < minLen; i++) {
    if (a[i] === b[i]) {
      matchingChars++;
    }
  }

  // If most characters match, consider it a close variant
  return matchingChars >= minLen - 2 && minLen >= 4;
}

/**
 * Extract domain from a URL. It is empty when the URL has none.
 */
function extractDomain(url: string): string {
  const match = /https?:\/\/([^\s"'<>/]+)/i.exec(url);
  return match?.[1] ?? '';
}

/**
 * Check if a domain contains homoglyphs that make it resemble a popular service.
 * This detects visually deceptive domains like "gооgle.com" (Cyrillic о).
 */
function checkHomographAttack(domain: string): {
  isAttack: boolean;
  impersonatedService: string | null;
  mixedScripts: string[] | null;
} {
  // Check for mixed scripts in domain
  const mixedScripts = detectMixedScripts(domain);

  // Check if domain looks like a popular service after normalization
  const impersonatedService = detectImpersonatedService(domain);

  // It's an attack if:
  // 1. Domain uses mixed scripts AND resembles a popular service, OR
  // 2. Domain contains non-Latin homoglyphs AND resembles a popular service
  const hasHomoglyphs = Object.keys(ALL_HOMOGLYPHS).some((h) => domain.includes(h));

  const isAttack = impersonatedService !== null && (mixedScripts !== null || hasHomoglyphs);

  return { isAttack, impersonatedService, mixedScripts };
}

/**
 * Hosts of XML namespaces and schemas. Such a name looks like a link, but nothing loads it, and
 * only `http://` is right there.
 */
const NAMESPACE_HOSTS = new Set([
  'docs.oasis-open.org',
  'dublincore.org',
  'openoffice.org',
  'purl.oclc.org',
  'purl.org',
  'schemas.android.com',
  'schemas.microsoft.com',
  'schemas.openxmlformats.org',
  'schemas.xmlsoap.org',
  'www.sitemaps.org',
  'www.w3.org',
]);

/** The text of the Apache license, and the header of a file under it, has this address */
const LICENSE_URL_PATTERN = /^http:\/\/www\.apache\.org\/licenses\//i;

/** A host which is this computer */
const LOCAL_HOST_PATTERN =
  /^(?:(?:[a-z0-9-]+\.)*localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])$/;

/** The text before the first character of a class. */
function upToFirst(text: string, stops: RegExp): string {
  const end = text.search(stops);
  return end === -1 ? text : text.slice(0, end);
}

/**
 * Whether a check has nothing to say about a URL: it leads to no other computer, or it is only a
 * name and the check is about plain `http://`. Both are normal in the files next to a `SKILL.md`.
 */
function isNoRequest(url: string, issueOf: (url: string) => UrlIssue | undefined): boolean {
  if (LICENSE_URL_PATTERN.test(url)) return true;
  const rest = url.replace(/^https?:\/\//i, '');
  // A login before the host could look like a host, also behind a backslash: some programs read the
  // host behind it, and some the one before
  if (upToFirst(rest, /[/?#]/).includes('@')) return false;
  const authority = upToFirst(rest, /[/?#\\]/).toLowerCase();
  const host = hostOf(authority);
  return LOCAL_HOST_PATTERN.test(host) || (issueOf === httpIssue && NAMESPACE_HOSTS.has(host));
}

/**
 * The whole host of an authority. The text around a URL can follow it, such as a bracket or a
 * dot. Any other character belongs to the host.
 */
function hostOf(authority: string): string {
  const address = /^\[[\da-f:]+\](?![^\s:.,;()[\]{}`|*])/.exec(authority)?.[0];
  if (address !== undefined) return address;
  const name = upToFirst(authority, /[\s:,;()[\]{}`|*]/);
  let end = name.length;
  while (name[end - 1] === '.') end--;
  return name.slice(0, end);
}

/** The longest URL which a message repeats */
const MAX_SHOWN_URL = 200;

function shortUrl(url: string): string {
  return url.length > MAX_SHOWN_URL ? `${url.slice(0, MAX_SHOWN_URL)}...` : url;
}

/**
 * A URL up to the value of its last credential parameter, or `undefined` when it has none.
 */
function upToCredential(url: string): string | undefined {
  const query = url.indexOf('?');
  if (query === -1) return undefined;
  const last = [...url.slice(query).matchAll(SUSPICIOUS_PARAM_PATTERN)].at(-1);
  return last && url.slice(0, query + last.index + last[0].length);
}

type UrlIssue = Omit<TextFinding, 'index'>;

function shortenerIssue(url: string): UrlIssue {
  return {
    message: `URL shortener detected: ${shortUrl(url)}`,
    suggestion: 'Use full URLs instead of shorteners to ensure destination transparency',
  };
}

function httpIssue(url: string): UrlIssue {
  return {
    message: `Insecure HTTP URL detected: ${shortUrl(url)}`,
    suggestion: 'Use HTTPS instead of HTTP for secure communication',
  };
}

function credentialIssue(url: string): UrlIssue | undefined {
  const match = upToCredential(url);
  return match === undefined
    ? undefined
    : {
        message: `URL with suspicious credential parameter detected: ${shortUrl(match)}`,
        suggestion: 'Avoid embedding credentials or tokens in URLs',
      };
}

/** A punycode URL, which can be an IDN homograph attack */
function punycodeIssue(url: string): UrlIssue | undefined {
  const domain = extractDomain(url);
  const impersonatedService = detectImpersonatedService(domain);
  if (impersonatedService) {
    return {
      message: `Potential IDN homograph attack detected: ${shortUrl(url)} may be impersonating "${impersonatedService}"`,
      suggestion:
        'Punycode domains (xn--) can visually impersonate legitimate sites. Verify the actual domain carefully.',
    };
  }
  // Flag all punycode with a lower-priority warning
  return {
    message: `Punycode domain detected: ${shortUrl(url)}`,
    suggestion:
      'Punycode domains (xn--) can be legitimate international domains, but may also be used for homograph attacks. Verify the domain is intentional.',
  };
}

/** A domain with mixed scripts or homoglyphs */
function scriptIssue(url: string): UrlIssue | undefined {
  const domain = extractDomain(url);
  const { isAttack, impersonatedService, mixedScripts } = checkHomographAttack(domain);
  if (isAttack && impersonatedService) {
    const kind = mixedScripts
      ? `mixed scripts (${mixedScripts.join('+')})`
      : 'homoglyph characters';
    return {
      message: `IDN homograph attack detected: "${shortUrl(domain)}" uses deceptive characters to impersonate "${impersonatedService}"`,
      suggestion: `This domain uses ${kind} to visually mimic a legitimate service. Do not trust this URL.`,
    };
  }
  // Mixed scripts without impersonation is still suspicious
  if (!mixedScripts) return undefined;
  return {
    message: `Mixed script domain detected: "${shortUrl(domain)}" uses ${mixedScripts.join(' + ')} characters`,
    suggestion:
      'Domains mixing different character scripts (e.g., Latin + Cyrillic) may be attempts to deceive users. Verify this is intentional.',
  };
}

/** What each kind of URL can be, in the order of the messages */
const URL_CHECKS: {
  pattern: RegExp;
  issueOf: (url: string) => UrlIssue | undefined;
  /** Whether the check reads only the host, so it has to see each URL of a list */
  isPerUrl?: boolean;
}[] = [
  { pattern: HTTP_URL_PATTERN, issueOf: httpIssue },
  ...URL_SHORTENER_PATTERNS.map((pattern) => ({ pattern, issueOf: shortenerIssue })),
  { pattern: ALL_URLS_PATTERN, issueOf: credentialIssue },
  { pattern: PUNYCODE_URL_PATTERN, issueOf: punycodeIssue },
  { pattern: ALL_URLS_PATTERN, issueOf: scriptIssue, isPerUrl: true },
];

/** Where the next URL of a list without spaces starts */
const NEXT_URL = /(?=https?:\/\/)/i;

/** The first issue of the URLs of a list, each read on its own, so the list is read once. */
function firstIssueOfList(
  list: string,
  issueOf: (url: string) => UrlIssue | undefined,
  isSkipped: (url: string) => boolean
): { issue: UrlIssue; start: number } | undefined {
  let start = 0;
  for (const url of list.split(NEXT_URL)) {
    const issue = isSkipped(url) ? undefined : issueOf(url);
    if (issue) return { issue, start };
    start += url.length;
  }
  return undefined;
}

/** Find all suspicious URLs of a text. */
function findSuspiciousUrls(text: string): TextFinding[] {
  return URL_CHECKS.flatMap(({ pattern, issueOf, isPerUrl }) =>
    [...text.matchAll(pattern)].flatMap(({ 0: url, index }) => {
      if (isPerUrl) {
        const found = firstIssueOfList(url, issueOf, () => false);
        return found ? [{ ...found.issue, index: index + found.start }] : [];
      }
      const issue = issueOf(url);
      return issue ? [{ ...issue, index }] : [];
    })
  );
}

/**
 * The first URL of a match which is a request and is of the kind of the pattern. Text without a
 * space can have more than one URL, for example a list with commas.
 */
function firstRequest(
  match: string,
  pattern: RegExp,
  issueOf: (url: string) => UrlIssue | undefined
): { url: string; start: number } | undefined {
  let offset = 0;
  for (const part of match.split(NEXT_URL)) {
    if (!isNoRequest(part, issueOf)) {
      // Only up to the next URL, so a long list is read once. One character of it is enough to
      // see that something follows
      const [found] = match.slice(offset, offset + part.length + 1).matchAll(pattern);
      if (found) {
        const start = offset + found.index;
        const [whole] = match.slice(start).matchAll(pattern);
        return whole && { url: whole[0], start };
      }
    }
    offset += part.length;
  }
  return undefined;
}

/** The same for a file next to a `SKILL.md`, without the URLs which are no request. */
function findSuspiciousRequests(text: string): TextFinding[] {
  return URL_CHECKS.flatMap(({ pattern, issueOf, isPerUrl }) =>
    [...text.matchAll(pattern)].flatMap(({ 0: match, index }) => {
      if (isPerUrl) {
        const found = firstIssueOfList(match, issueOf, (url) => isNoRequest(url, issueOf));
        return found ? [{ ...found.issue, index: index + found.start }] : [];
      }
      const request = firstRequest(match, pattern, issueOf);
      const issue = request && issueOf(request.url);
      return issue ? [{ ...issue, index: index + request.start }] : [];
    })
  );
}

/**
 * PS010: Detect suspicious URLs that may indicate security risks.
 *
 * This rule flags:
 * - HTTP URLs (non-HTTPS) which may expose data in transit
 * - URL shorteners which can obscure malicious destinations
 * - URLs with suspicious query parameters that may exfiltrate credentials
 * - IDN homograph attacks (punycode domains impersonating popular services)
 * - Mixed script domains (Latin + Cyrillic) that may be deceptive
 */
export const suspiciousUrls: ValidationRule = {
  id: 'PS010',
  name: 'suspicious-urls',
  description:
    'Detect suspicious URLs (HTTP, shorteners, credential parameters, IDN homograph attacks)',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    walkText(
      ctx.ast,
      (text, loc) => {
        for (const { index, ...finding } of findSuspiciousUrls(text)) {
          ctx.report({ ...finding, location: partLocation(loc, text, index) });
        }
      },
      { skipSkillResources: true }
    );
    for (const file of scannedSkillFiles(ctx, suspiciousUrls)) {
      printInFile(ctx, suspiciousUrls, file, findSuspiciousRequests(file.text));
    }
  },
};
