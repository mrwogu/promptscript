/**
 * Keeps docs/reference/diagnostics.md in step with the codes of the source.
 *
 * The meaning, the example and the fix of a code are written by hand. The fact
 * line under each heading comes from the source. The eval codes are a table of
 * the doc comments in the source.
 *
 *   --write  add a skeleton for a new code and update the fact lines
 *   --check  fail when the page and the source differ
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ErrorCode } from '../packages/core/src/errors/base.js';
import { allRules } from '../packages/validator/src/rules/index.js';

const ROOT = resolve(import.meta.dirname, '..');
const PAGE = join(ROOT, 'docs/reference/diagnostics.md');

/** Files which declare codes as `PSnnnn_NAME` constants. */
const CONSTANT_FILES = [
  'packages/cli/src/commands/release/errors.ts',
  'packages/cli/src/utils/governance-error.ts',
];

/** Codes with a doc comment for each, listed in one table at the end. */
const EVAL_FILE = 'packages/eval/src/errors.ts';

const EVAL_HEADING = '## Evals';

/** Codes which the source writes as a literal only. */
const LITERAL_CODES: Record<string, string> = {
  PS0000: 'NO_CODE',
  PS4000: 'FORMATTER_FAILED',
  PS4001: 'OUTPUT_PATH_COLLISION',
  PS4002: 'RESOURCE_CAPABILITY',
  PS4003: 'AGENT_COMPATIBILITY',
  PS4004: 'MODEL_COMPATIBILITY',
  PS4005: 'SKILL_CONTRACT',
};

/**
 * Declared codes which a user never sees. They have no entry on the page. This
 * list is checked by hand only.
 */
const NOT_SHOWN: Record<string, string> = {
  PS007: 'the lists of deprecated blocks and fields are empty',
  PS022: 'the resolver stops with PS2030 before the rule runs',
  PS1001: 'the lexer reports an unterminated string as PS1000',
  PS1002: 'the parser reports PS1000, nothing creates UnexpectedTokenError',
  PS2003: 'nothing creates it',
  PS2004: 'the CLI reports a failed clone as PS2000',
  PS2005: 'the CLI reports failed authentication as PS2000',
  PS2006: 'the CLI reports a missing ref as PS2000',
  PS2010: 'the resolver reports a missing parameter as PS2000',
  PS2011: 'the resolver reports an unknown parameter as PS2000',
  PS2012: 'the resolver reports a parameter type as PS2000',
  PS2013: 'the resolver reports an undefined variable as PS2000',
  PS2020: 'an unknown alias is reported as PS2000',
  PS2021: 'nothing creates RegistryPathNotFoundError',
  PS2022: 'nothing creates SemverNoMatchError',
  PS2024: 'nothing creates OfflineResolveError',
  PS2025: 'nothing creates RateLimitError',
  PS3000: 'nothing creates ValidationError',
  PS3001: 'nothing uses it',
  PS3003: 'nothing uses it',
  PS3004: 'nothing uses it',
};

/** Warning rules which report some of their findings as errors. */
function rulesWithErrorFindings(): Set<string> {
  const folder = join(ROOT, 'packages/validator/src/rules');
  const ids = readdirSync(folder)
    .filter((file) => file.endsWith('.ts'))
    .map((file) => readFileSync(join(folder, file), 'utf8'))
    .filter((source) => /severity: 'error'/.test(source))
    .filter((source) => /defaultSeverity: 'warning'/.test(source))
    .map((source) => /\bid: '(PS\d+)'/.exec(source)?.[1] ?? '');
  return new Set(ids);
}

/** Every declared code with the fact line of its entry. */
function declaredCodes(): Map<string, string> {
  const codes = new Map<string, string>();
  const errorFindings = rulesWithErrorFindings();
  for (const rule of allRules) {
    const severity = errorFindings.has(rule.id)
      ? 'warning by default, some findings are errors'
      : `${rule.defaultSeverity} by default`;
    // PS001 and PS002 are one rule
    codes.set(rule.id, `_Rule \`${rule.name}\`, ${severity}._`);
  }
  for (const [name, code] of Object.entries(ErrorCode)) codes.set(code, `_\`${name}\`_`);
  for (const file of CONSTANT_FILES) {
    const source = readFileSync(join(ROOT, file), 'utf8');
    for (const [, name, code = ''] of source.matchAll(/const PS\d+_(\w+) = '(PS\d+)'/g)) {
      codes.set(code, `_\`${name}\`_`);
    }
  }
  for (const [code, name] of Object.entries(LITERAL_CODES)) codes.set(code, `_\`${name}\`_`);
  return codes;
}

/** Codes written as a string literal in the sources of the packages. */
function usedCodes(): Map<string, string> {
  const used = new Map<string, string>();
  for (const entry of readdirSync(join(ROOT, 'packages'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const source = join(ROOT, 'packages', entry.name, 'src');
    let files: string[];
    try {
      files = readdirSync(source, { recursive: true, encoding: 'utf8' });
    } catch {
      continue;
    }
    for (const file of files) {
      if (!/\.tsx?$/.test(file) || /__tests__|\.spec\.|\.test\./.test(file)) continue;
      const text = readFileSync(join(source, file), 'utf8');
      for (const [, code = ''] of text.matchAll(/['"`](PS\d{3,4})['"`]/g)) {
        used.set(code, join('packages', entry.name, 'src', file));
      }
    }
  }
  return used;
}

/** The meaning of each eval code, from its doc comment. */
function evalCodes(): Map<string, string> {
  const source = readFileSync(join(ROOT, EVAL_FILE), 'utf8');
  const entries = source.matchAll(/\/\*\* (.+) \*\/\n\s*\w+: '(PS\d+)'/g);
  return new Map([...entries].map(([, meaning = '', code = '']) => [code, meaning]));
}

function evalRow(code: string, meaning: string): string {
  return `| <a id="${code.toLowerCase()}"></a>${code} | ${meaning} |`;
}

function evalTable(): string {
  const rows = [...evalCodes()].map(([code, meaning]) => evalRow(code, meaning));
  return [
    EVAL_HEADING,
    '',
    'The codes of `prs eval`. The message of a finding says what to change, see the [eval guide](../guides/evals.md).',
    '',
    '| Code | Meaning |',
    '| ---- | ------- |',
    ...rows,
    '',
  ].join('\n');
}

/** A table row without the padding which Prettier adds. */
function unpad(row: string): string {
  return row
    .split('|')
    .map((cell) => cell.trim())
    .join('|');
}

function insert(page: string, code: string, fact: string): string {
  const entry = `### ${code}\n\n${fact}\n\nTODO meaning.\n\n**Fix:** TODO\n\n`;
  const after = [...page.matchAll(/^### PS(\d+)$/gm)].find(
    (match) => Number(match[1]) > Number(code.slice(2))
  );
  if (after !== undefined) return page.slice(0, after.index) + entry + page.slice(after.index);
  const [entries = '', table] = page.split(`\n${EVAL_HEADING}\n`);
  const rest = table === undefined ? '' : `\n\n${EVAL_HEADING}\n${table}`;
  return `${entries.trimEnd()}\n\n${entry.trimEnd()}${rest}\n`;
}

/** Put the fact line under the heading, in place of an older one. */
function withFact(page: string, code: string, fact: string): string {
  return page.replace(
    new RegExp(`^(### ${code}\n\n)(?:_[^\n]*_\n\n)?`, 'm'),
    (_, heading: string) => `${heading}${fact}\n\n`
  );
}

/** What is wrong with the entry of a code, if anything. */
function entryProblem(code: string, fact: string, body: string | undefined): string | undefined {
  if (body === undefined) return `${code} has no entry`;
  if (!body.startsWith(fact)) return `${code}: fact line is not ${fact}`;
  const text = body.slice(fact.length).trim();
  if (/^(?!\*\*Fix|TODO)[\s\S]+\*\*Fix:\*\* (?!TODO)\S/.test(text)) return undefined;
  return `${code}: meaning or fix is missing`;
}

function evalProblems(page: string): string[] {
  const rows = new Set(page.split('\n').map(unpad));
  const evals = evalCodes();
  const missing = [...evals]
    .filter(([code, meaning]) => !rows.has(unpad(evalRow(code, meaning))))
    .map(([code]) => `${code}: no row with the doc comment of ${EVAL_FILE}`);
  const gone = [...page.matchAll(/^\| <a id="ps\d+"><\/a>(PS\d+) /gm)]
    .filter(([, code = '']) => !evals.has(code))
    .map(([, code]) => `${code}: ${EVAL_FILE} no longer has it`);
  return [...missing, ...gone];
}

/** Codes which the source uses and no list declares, and literals it no longer writes. */
function literalProblems(codes: Map<string, string>): string[] {
  const evals = evalCodes();
  const used = usedCodes();
  const unknown = [...used]
    .filter(([code]) => !codes.has(code) && !evals.has(code))
    .map(([code, file]) => `${code} of ${file} is in no list of codes`);
  const gone = Object.keys(LITERAL_CODES)
    .filter((code) => !used.has(code))
    .map((code) => `${code} is in LITERAL_CODES, but the source does not write it`);
  return [...unknown, ...gone];
}

function problemsOf(page: string, codes: Map<string, string>): string[] {
  const problems: string[] = [];
  const entries = new Map(
    page
      .split(/^### /m)
      .slice(1)
      .map((section) => {
        const [code = '', ...body] = section.split(/^## /m)[0]!.split('\n');
        return [code, body.join('\n').trim()];
      })
  );

  for (const [code, fact] of codes) {
    if (code in NOT_SHOWN) continue;
    const problem = entryProblem(code, fact, entries.get(code));
    if (problem !== undefined) problems.push(problem);
  }
  for (const code of entries.keys()) {
    if (!codes.has(code) || code in NOT_SHOWN) problems.push(`${code} must not have an entry`);
  }
  problems.push(...evalProblems(page), ...literalProblems(codes));
  return problems;
}

const codes = declaredCodes();
let page = readFileSync(PAGE, 'utf8');

if (process.argv.includes('--write')) {
  for (const [code, fact] of codes) {
    if (code in NOT_SHOWN) continue;
    page = page.includes(`\n### ${code}\n`) ? withFact(page, code, fact) : insert(page, code, fact);
  }
  const [entries = ''] = page.split(`\n${EVAL_HEADING}\n`);
  writeFileSync(PAGE, `${entries.trimEnd()}\n\n${evalTable()}`);
  page = readFileSync(PAGE, 'utf8');
}

const problems = problemsOf(page, codes);
if (problems.length > 0) {
  console.error(`${problems.join('\n')}\n\nSee scripts/diagnostics.mts`);
  process.exitCode = 1;
}
