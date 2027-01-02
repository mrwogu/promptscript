#!/usr/bin/env node --import @swc-node/register/esm-register
/**
 * Validates all PromptScript code examples in documentation.
 *
 * Usage:
 *   pnpm docs:validate                 # Validate all examples
 *   pnpm docs:validate --check         # CI mode (exit 1 on errors)
 *   pnpm docs:validate --update-snapshots  # Update output snapshots
 *   pnpm docs:validate --update-outputs    # Update inline output blocks in docs
 *
 * Output blocks in documentation:
 *   Use <!-- output:TARGET for="META_ID" --> to mark expected output blocks.
 *   The validator will compare them against actual compiled output.
 *
 *   Main output file:
 *     <!-- output:github for="my-example" -->
 *     ```markdown
 *     ## shortcuts
 *     - /review: Review code
 *     ```
 *     <!-- /output -->
 *
 *   Additional files (e.g., .prompt.md):
 *     <!-- output:github for="my-example" file="prompts/test.prompt.md" -->
 *     ```markdown
 *     ---
 *     description: 'Test prompt'
 *     ---
 *     Write tests.
 *     ```
 *     <!-- /output -->
 */

import {
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
  mkdirSync,
  existsSync,
  rmSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import {
  exampleFileName,
  findUnboundNames,
  isTemplateFile,
  readExampleFiles,
} from './docs-example-files.mjs';
import { CODE_BLOCK_REGEX, OUTPUT_BLOCK_REGEX } from './docs-fences.mjs';

// Import PromptScript packages (using swc-node for direct TypeScript imports)
import { parse, type ParseResult } from '../packages/parser/src/index.js';
import { validate, type ValidationResult } from '../packages/validator/src/index.js';
import { compile, type CompileResult } from '../packages/browser-compiler/src/index.js';

// Types

interface CodeBlock {
  content: string;
  file: string;
  line: number;
  column: number;
  metaId: string | null;
  rawMatch: string;
  /** Files of the same page which the example can import. */
  pageFiles: ReadonlyMap<string, string>;
  /** A marked file with `params`, compiled only through the example which uses it. */
  isTemplate: boolean;
}

interface ValidationError {
  file: string;
  line: number;
  column: number;
  code: string;
  message: string;
  context?: string;
  suggestion?: string;
}

interface SnapshotDiff {
  file: string;
  metaId: string;
  target: string;
  expected: string;
  actual: string;
}

interface OutputBlock {
  target: string;
  metaId: string;
  outputFile: string | null; // null = main output file, string = specific file path
  expectedOutput: string;
  fence: string;
  file: string;
  line: number;
  startIndex: number;
  endIndex: number;
  rawMatch: string;
}

interface OutputMismatch {
  file: string;
  line: number;
  metaId: string;
  target: string;
  expected: string;
  actual: string;
}

interface ValidationStats {
  filesProcessed: number;
  codeBlocksFound: number;
  parseErrors: number;
  validationErrors: number;
  unboundNames: number;
  snapshotDiffs: number;
  snapshotsUpdated: number;
  snapshotsRemoved: number;
  outputBlocksFound: number;
  outputMismatches: number;
  outputsUpdated: number;
}

// Constants

const DOCS_DIR = 'docs';
const SNAPSHOTS_DIR = 'docs/__snapshots__';
/** Examples, as `file#id`, which print a `{{name}}` without a value on purpose. */
const UNBOUND_ON_PURPOSE = new Set([
  // One phase without its parent, the text before it says where the value comes from
  'docs/guides/skill-composition.md#triage',
]);
const TARGETS = ['claude', 'github', 'cursor'] as const;
const TARGET_EXTENSIONS: Record<string, string> = {
  claude: '.md',
  github: '.md',
  cursor: '.mdc',
};

// Colors for terminal output
const colors = {
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  blue: (s: string) => `\x1b[34m${s}\x1b[0m`,
  gray: (s: string) => `\x1b[90m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
};

// Extraction utilities

/**
 * Remove common leading whitespace from all lines (dedent).
 */
function dedent(text: string): string {
  const lines = text.split('\n');

  let minIndent = Infinity;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const match = line.match(/^(\s*)/);
    if (match) {
      minIndent = Math.min(minIndent, match[1].length);
    }
  }

  if (minIndent === Infinity || minIndent === 0) {
    return text;
  }

  return lines.map((line) => line.slice(minIndent)).join('\n');
}

/**
 * Extract @meta.id from code content.
 */
function extractMetaId(code: string): string | null {
  // Match @meta { id: "value" ... } or @meta { id: "value", ... }
  const match = code.match(/@meta\s*\{\s*id:\s*"([^"]+)"/);
  return match ? match[1] : null;
}

/**
 * Generate a short hash for code without meta.id.
 */
function hashCode(code: string): string {
  return createHash('md5').update(code).digest('hex').slice(0, 8);
}

/**
 * Recursively find all markdown files in a directory.
 */
function findMarkdownFiles(dir: string): string[] {
  const files: string[] = [];

  if (!existsSync(dir)) {
    return files;
  }

  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      // Skip special directories
      if (
        !['node_modules', 'dist', '.git', 'coverage', 'api-reference', '__snapshots__'].includes(
          entry
        )
      ) {
        files.push(...findMarkdownFiles(fullPath));
      }
    } else if (entry.endsWith('.md')) {
      files.push(fullPath);
    }
  }

  return files;
}

/**
 * Check whether a fragment is made up solely of import statements.
 */
function isImportOnly(content: string): boolean {
  const lines = content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  return (
    lines.length > 0 &&
    lines.every((line) => /^@(?:use|inherit)\s/.test(line) && !line.includes('{'))
  );
}

/**
 * Check if a code block should be skipped for validation.
 * Returns true for fragments, multi-file examples, and intentionally invalid examples.
 */
function shouldSkipBlock(content: string, markdownContext: string): boolean {
  // Skip blocks that show multiple files (have multiple # FileName patterns)
  const fileHeaderPattern = /^# [A-Za-z][\w.-]*\.prs$/gm;
  const fileHeaders = content.match(fileHeaderPattern);
  if (fileHeaders && fileHeaders.length > 1) {
    return true;
  }

  // Skip blocks marked as invalid examples (❌ Invalid, # Invalid, etc.)
  if (content.includes('# ❌') || content.includes('❌ Invalid') || content.includes('# Invalid')) {
    return true;
  }

  // Skip blocks preceded by "**Wrong:**" in markdown context (intentionally invalid examples)
  if (markdownContext.includes('**Wrong:**') || markdownContext.includes('Wrong:')) {
    return true;
  }

  // Skip blocks preceded by "**❌ Invalid:**" or "**✅ Valid:**" markers
  // These are typically showing intentionally broken or fixed examples
  if (markdownContext.includes('**❌ Invalid:**') || markdownContext.includes('❌ Invalid:')) {
    return true;
  }
  if (markdownContext.includes('**✅ Valid') || markdownContext.includes('✅ Valid')) {
    return true;
  }

  // Skip blocks with placeholder syntax like { ... } - these are structural overviews
  if (content.includes('{ ... }') || content.includes('{...}')) {
    return true;
  }

  // Skip blocks that appear to be fragments (don't have @meta or meaningful structure)
  const hasMetaBlock = content.includes('@meta');
  const hasMainBlocks = /@(identity|standards|context|knowledge|guards)\s*\{/.test(content);

  // If no @meta and no main blocks, it's likely a fragment showing partial
  // syntax - unless every line is an import, which the parser accepts on its
  // own and which is where import path syntax is documented.
  if (!hasMetaBlock && !hasMainBlocks && !isImportOnly(content)) {
    return true;
  }

  // Skip blocks with unquoted file paths in arrays (e.g., ./references/foo.md)
  if (/^\s+\.\/[\w/.-]+\.md\s*$/m.test(content)) {
    return true;
  }

  // Skip blocks that are showing YAML-like config syntax (not .prs)
  if (
    content.match(/^tags:\s*\[/) ||
    content.match(/^code:\s*\{/) ||
    content.match(/^strictness:\s*range/)
  ) {
    return true;
  }

  // Skip blocks that show registry namespaces as standalone examples
  if (content.match(/^@inherit\s+@[\w/-]+@v[\d.]+$/m) && !hasMetaBlock) {
    return true;
  }

  return false;
}

/**
 * Extract all code blocks from a markdown file.
 */
function extractCodeBlocks(filePath: string): CodeBlock[] {
  const content = readFileSync(filePath, 'utf-8');
  const blocks: CodeBlock[] = [];
  const pageFiles = readExampleFiles(content);

  let match: RegExpExecArray | null;
  CODE_BLOCK_REGEX.lastIndex = 0;

  while ((match = CODE_BLOCK_REGEX.exec(content)) !== null) {
    const codeContent = match[2];
    const trimmedCode = dedent(codeContent).trim();

    // Skip empty or very short examples
    if (trimmedCode.length < 10) {
      continue;
    }

    // Calculate line number
    const beforeMatch = content.slice(0, match.index);
    const line = (beforeMatch.match(/\n/g) || []).length + 1;

    // Calculate column (position in line)
    const lastNewline = beforeMatch.lastIndexOf('\n');
    const column = match.index - lastNewline;

    // Get surrounding markdown context (look for headers or special markers)
    const contextStart = Math.max(0, match.index - 200);
    const contextEnd = Math.min(content.length, match.index + match[0].length + 100);
    const markdownContext = content.slice(contextStart, contextEnd);

    // Skip blocks that shouldn't be validated
    if (shouldSkipBlock(trimmedCode, markdownContext)) {
      continue;
    }

    const metaId = extractMetaId(trimmedCode);

    blocks.push({
      content: trimmedCode,
      file: filePath,
      line,
      column,
      metaId,
      rawMatch: match[0],
      pageFiles,
      isTemplate:
        exampleFileName(content, match.index) !== undefined && isTemplateFile(trimmedCode),
    });
  }

  return blocks;
}

/**
 * Report each `{{name}}` which a compiled example prints, because no file gave it a value.
 */
function unboundNameErrors(
  block: CodeBlock,
  outputs: Map<string, string>,
  rootDir: string
): ValidationError[] {
  const id = `${relative(rootDir, block.file)}#${block.metaId}`;
  if (UNBOUND_ON_PURPOSE.has(id)) return [];
  return findUnboundNames(outputs.values()).map((name) => ({
    file: block.file,
    line: block.line,
    column: block.column,
    code: 'unbound-name',
    message: `The compiled example prints {{${name}}}, because no file gives it a value`,
    suggestion:
      'Mark this file with <!-- playground-link-file: NAME.prs --> and add the file which gives the value.',
  }));
}

/**
 * Extract all output blocks from a markdown file.
 * These are marked with <!-- output:TARGET for="META_ID" [file="PATH"] --> comments.
 */
function extractOutputBlocks(filePath: string): OutputBlock[] {
  const content = readFileSync(filePath, 'utf-8');
  const blocks: OutputBlock[] = [];

  let match: RegExpExecArray | null;
  OUTPUT_BLOCK_REGEX.lastIndex = 0;

  while ((match = OUTPUT_BLOCK_REGEX.exec(content)) !== null) {
    const target = match[1];
    const metaId = match[2];
    const outputFile = match[3] || null; // Optional file attribute
    const expectedOutput = match[5].trim();

    // Calculate line number
    const beforeMatch = content.slice(0, match.index);
    const line = (beforeMatch.match(/\n/g) || []).length + 1;

    blocks.push({
      target,
      metaId,
      outputFile,
      expectedOutput,
      fence: match[4],
      file: filePath,
      line,
      startIndex: match.index,
      endIndex: match.index + match[0].length,
      rawMatch: match[0],
    });
  }

  return blocks;
}

// Validation utilities

/**
 * Parse each import line of a fragment on its own.
 */
function parseImportLines(block: CodeBlock): ValidationError[] {
  const errors: ValidationError[] = [];

  block.content.split('\n').forEach((line, index) => {
    const statement = line.trim();
    if (statement.length === 0 || statement.startsWith('#')) return;

    const result = parse(statement);
    if (result.errors.length === 0) return;

    errors.push({
      file: block.file,
      line: block.line + index,
      column: block.column,
      code: 'PS1000',
      message: result.errors[0]?.message ?? 'Import statement could not be parsed',
      context: statement,
    });
  });

  return errors;
}

/**
 * Parse a code block and return errors.
 */
function parseCodeBlock(block: CodeBlock): ValidationError[] {
  const errors: ValidationError[] = [];

  // An import-only fragment usually lists alternative forms of one directive,
  // so each line is checked on its own rather than as a single program.
  if (isImportOnly(block.content)) {
    return parseImportLines(block);
  }

  try {
    const result: ParseResult = parse(block.content);

    if (!result.success || result.errors.length > 0) {
      for (const error of result.errors) {
        const errorLine = block.line + (error.line ?? 1) - 1;
        const errorColumn = error.column ?? block.column;

        // Extract context line
        const lines = block.content.split('\n');
        const contextLine = lines[error.line ? error.line - 1 : 0] ?? '';

        // Generate suggestion for common errors
        let suggestion: string | undefined;
        if (error.message.includes('Unexpected token') && contextLine.includes(',')) {
          suggestion = 'Remove comma. PromptScript uses space-separated key-value pairs in blocks.';
        }

        errors.push({
          file: block.file,
          line: errorLine,
          column: errorColumn,
          code: 'PS1000',
          message: error.message,
          context: contextLine,
          suggestion,
        });
      }
    }
  } catch (err) {
    errors.push({
      file: block.file,
      line: block.line,
      column: block.column,
      code: 'PS0000',
      message: `Parse error: ${(err as Error).message}`,
    });
  }

  return errors;
}

/**
 * Validate parsed AST and return errors.
 */
function validateCodeBlock(block: CodeBlock): ValidationError[] {
  const errors: ValidationError[] = [];

  try {
    const parseResult = parse(block.content);
    if (!parseResult.success || !parseResult.ast) {
      return []; // Parse errors already reported
    }

    const validationResult: ValidationResult = validate(parseResult.ast, {
      // Disable some rules for doc examples
      disableRules: ['required-meta-id', 'required-meta-syntax'],
    });

    for (const error of validationResult.errors) {
      const errorLine = block.line + (error.location?.line ?? 1) - 1;

      errors.push({
        file: block.file,
        line: errorLine,
        column: error.location?.column ?? block.column,
        code: error.ruleId,
        message: error.message,
      });
    }
  } catch (err) {
    errors.push({
      file: block.file,
      line: block.line,
      column: block.column,
      code: 'PS0000',
      message: `Validation error: ${(err as Error).message}`,
    });
  }

  return errors;
}

// Snapshot utilities

/**
 * Get the snapshot directory path for a code block.
 * Keys snapshots by content, not position: meta.id + content hash for id blocks,
 * content hash for blocks without a meta.id. Unrelated line edits around a block
 * stop forcing snapshot renames, and the hash still distinguishes blocks
 * that share the same meta.id in one file.
 */
function getSnapshotDir(block: CodeBlock, rootDir: string): string {
  const relFile = relative(rootDir, block.file);
  const contentHash = hashCode(block.content);
  const identifier = block.metaId ? `${block.metaId}_H${contentHash}` : `_hash_${contentHash}`;
  return join(rootDir, SNAPSHOTS_DIR, relFile, identifier);
}

/**
 * Compile a code block for all targets.
 * Returns a map where keys are either:
 * - "target" for main output file (e.g., "github" -> copilot-instructions.md)
 * - "target:path" for additional files (e.g., "github:prompts/test.prompt.md")
 */
async function compileCodeBlock(block: CodeBlock): Promise<Map<string, string> | null> {
  try {
    const files = new Map<string, string>([...block.pageFiles, ['example.prs', block.content]]);

    // Use 'full' version to generate all additional files (prompts, instructions, skills, agents)
    const formattersWithConfig = TARGETS.map((name) => ({
      name,
      config: { version: 'full' },
    }));

    const result: CompileResult = await compile(files, 'example.prs', {
      formatters: formattersWithConfig,
      bundledRegistry: true,
    });

    if (!result.success) {
      return null;
    }

    const outputs = new Map<string, string>();
    // Track main output files per formatter
    const mainFiles: Record<string, string> = {
      claude: 'CLAUDE.md',
      github: '.github/copilot-instructions.md',
      cursor: '.cursor/rules/project.mdc',
    };

    for (const [path, output] of result.outputs) {
      // Determine formatter from path
      let formatter: string | null = null;
      if (path.includes('CLAUDE') || path === 'CLAUDE.md' || path.startsWith('.claude/')) {
        formatter = 'claude';
      } else if (path.includes('.github') || path.includes('copilot')) {
        formatter = 'github';
      } else if (path.includes('.cursor')) {
        formatter = 'cursor';
      }

      if (!formatter) continue;

      // Check if this is the main output file
      const isMainFile = path === mainFiles[formatter] || path.endsWith(mainFiles[formatter]);

      if (isMainFile) {
        // Main file: use just the formatter name as key
        outputs.set(formatter, output.content);
      } else {
        // Additional file: use "formatter:relativePath" as key
        // Extract relative path within the formatter's directory
        let relativePath = path;
        if (formatter === 'github' && path.startsWith('.github/')) {
          relativePath = path.slice('.github/'.length);
        } else if (formatter === 'cursor' && path.startsWith('.cursor/')) {
          relativePath = path.slice('.cursor/'.length);
        } else if (formatter === 'claude' && path.startsWith('.claude/')) {
          relativePath = path.slice('.claude/'.length);
        }
        outputs.set(`${formatter}:${relativePath}`, output.content);
      }
    }

    return outputs;
  } catch {
    return null;
  }
}

/**
 * Read existing snapshot for a target.
 */
function readSnapshot(snapshotDir: string, target: string): string | null {
  const ext = TARGET_EXTENSIONS[target] ?? '.md';
  const path = join(snapshotDir, `${target}${ext}`);
  if (existsSync(path)) {
    return readFileSync(path, 'utf-8');
  }
  return null;
}

/**
 * Write snapshot for a target.
 */
function writeSnapshot(snapshotDir: string, target: string, content: string): void {
  mkdirSync(snapshotDir, { recursive: true });
  const ext = TARGET_EXTENSIONS[target] ?? '.md';
  const path = join(snapshotDir, `${target}${ext}`);
  writeFileSync(path, content);
}

/**
 * Compare snapshots and return diffs.
 */
function compareSnapshots(
  block: CodeBlock,
  outputs: Map<string, string>,
  rootDir: string
): SnapshotDiff[] {
  const diffs: SnapshotDiff[] = [];
  const snapshotDir = getSnapshotDir(block, rootDir);

  for (const target of TARGETS) {
    const actual = outputs.get(target);
    if (!actual) continue;

    const expected = readSnapshot(snapshotDir, target);
    if (expected === null) {
      // No snapshot exists
      diffs.push({
        file: block.file,
        metaId: block.metaId ?? hashCode(block.content),
        target,
        expected: '(no snapshot)',
        actual,
      });
    } else if (normalizeOutput(expected) !== normalizeOutput(actual)) {
      diffs.push({
        file: block.file,
        metaId: block.metaId ?? hashCode(block.content),
        target,
        expected,
        actual,
      });
    }
  }

  return diffs;
}

/**
 * Normalize output for comparison (ignore timestamps, trailing whitespace, quote styles, etc.).
 */
function normalizeOutput(content: string): string {
  return (
    content
      // Remove PromptScript timestamp markers
      .replace(
        /<!-- PromptScript \d{4}-\d{2}-\d{2}T[\d:.]+ - do not edit -->/g,
        '<!-- PromptScript TIMESTAMP - do not edit -->'
      )
      // Normalize line endings
      .replace(/\r\n/g, '\n')
      // Normalize YAML quote styles (single to double quotes for consistent comparison)
      // This handles Prettier reformatting '**/*.ts' to "**/*.ts"
      .replace(/: '([^']+)'/g, ': "$1"')
      .replace(/- '([^']+)'/g, '- "$1"')
      // Normalize inline list format from Prettier (collapse to multiline for comparison)
      // "- item1 - item2" becomes "- item1\n- item2" equivalent
      .replace(/ - /g, '\n- ')
      // Remove leading whitespace before list items (indentation normalization)
      .replace(/^(\s*)- /gm, '- ')
      // Remove trailing whitespace from each line
      .split('\n')
      .map((line) => line.trimEnd())
      .join('\n')
      // Remove trailing newlines
      .trimEnd()
  );
}

/**
 * Update snapshots for a code block.
 */
function updateSnapshots(block: CodeBlock, outputs: Map<string, string>, rootDir: string): number {
  const snapshotDir = getSnapshotDir(block, rootDir);
  let updated = 0;

  for (const target of TARGETS) {
    const content = outputs.get(target);
    if (content) {
      writeSnapshot(snapshotDir, target, content);
      updated++;
    }
  }

  return updated;
}

/**
 * Get all snapshot directories that currently exist.
 */
function getExistingSnapshotDirs(rootDir: string): Set<string> {
  const snapshotsBase = join(rootDir, SNAPSHOTS_DIR);
  const existing = new Set<string>();

  if (!existsSync(snapshotsBase)) {
    return existing;
  }

  // Recursively find all snapshot directories (those containing target files)
  function walkDir(dir: string): void {
    if (!existsSync(dir)) return;

    for (const entry of readdirSync(dir)) {
      const fullPath = join(dir, entry);
      const stat = statSync(fullPath);

      if (stat.isDirectory()) {
        // Check if this directory contains snapshot files (claude.md, github.md, cursor.mdc)
        const hasSnapshots = TARGETS.some((target) => {
          const ext = TARGET_EXTENSIONS[target] ?? '.md';
          return existsSync(join(fullPath, `${target}${ext}`));
        });

        if (hasSnapshots) {
          existing.add(fullPath);
        } else {
          // Continue walking subdirectories
          walkDir(fullPath);
        }
      }
    }
  }

  walkDir(snapshotsBase);
  return existing;
}

/**
 * Clean up stale snapshot directories that are no longer valid.
 * A snapshot is stale if its directory doesn't match any current code block.
 */
function cleanStaleSnapshots(validSnapshotDirs: Set<string>, rootDir: string): number {
  const existing = getExistingSnapshotDirs(rootDir);
  let removed = 0;

  for (const dir of existing) {
    if (!validSnapshotDirs.has(dir)) {
      // This snapshot directory is stale - remove it
      rmSync(dir, { recursive: true, force: true });
      removed++;
    }
  }

  // Also clean up empty parent directories in __snapshots__
  const snapshotsBase = join(rootDir, SNAPSHOTS_DIR);
  cleanEmptyDirs(snapshotsBase);

  return removed;
}

/**
 * Recursively remove empty directories.
 */
function cleanEmptyDirs(dir: string): boolean {
  if (!existsSync(dir)) return true;

  const entries = readdirSync(dir);
  let allEmpty = true;

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      const isEmpty = cleanEmptyDirs(fullPath);
      if (!isEmpty) {
        allEmpty = false;
      }
    } else {
      allEmpty = false;
    }
  }

  // If directory is empty, remove it (but not the root __snapshots__ dir)
  if (allEmpty && dir !== join(process.cwd(), SNAPSHOTS_DIR)) {
    rmSync(dir, { recursive: true, force: true });
    return true;
  }

  return allEmpty;
}

/** Examples of two pages can have the same id. */
function outputKeyOf(block: Pick<CodeBlock, 'file' | 'metaId'>): string {
  return `${block.file}#${block.metaId}`;
}

/**
 * Validate output blocks against compiled outputs.
 */
function validateOutputBlocks(
  outputBlocks: OutputBlock[],
  compiledOutputs: Map<string, Map<string, string>>
): OutputMismatch[] {
  const mismatches: OutputMismatch[] = [];

  for (const block of outputBlocks) {
    const outputs = compiledOutputs.get(outputKeyOf(block));
    if (!outputs) {
      // No compiled output for this metaId - the source example might not exist or failed to compile
      mismatches.push({
        file: block.file,
        line: block.line,
        metaId: block.metaId,
        target: block.outputFile ? `${block.target}:${block.outputFile}` : block.target,
        expected: block.expectedOutput,
        actual: `(no compiled output - check if example with id="${block.metaId}" exists and compiles)`,
      });
      continue;
    }

    // Build the key to look up: either "target" or "target:path"
    const outputKey = block.outputFile ? `${block.target}:${block.outputFile}` : block.target;
    const actualOutput = outputs.get(outputKey);

    if (!actualOutput) {
      // If looking for a specific file, list available files for this target
      const availableFiles = Array.from(outputs.keys())
        .filter((k) => k === block.target || k.startsWith(`${block.target}:`))
        .join(', ');
      mismatches.push({
        file: block.file,
        line: block.line,
        metaId: block.metaId,
        target: outputKey,
        expected: block.expectedOutput,
        actual: `(no output for "${outputKey}". Available: ${availableFiles || 'none'})`,
      });
      continue;
    }

    // Compare normalized outputs
    if (normalizeOutput(block.expectedOutput) !== normalizeOutput(actualOutput)) {
      mismatches.push({
        file: block.file,
        line: block.line,
        metaId: block.metaId,
        target: outputKey,
        expected: block.expectedOutput,
        actual: actualOutput,
      });
    }
  }

  return mismatches;
}

/**
 * Update output blocks in markdown files with actual compiled output.
 */
function updateOutputBlocks(
  outputBlocks: OutputBlock[],
  compiledOutputs: Map<string, Map<string, string>>
): number {
  // Group blocks by file
  const blocksByFile = new Map<string, OutputBlock[]>();
  for (const block of outputBlocks) {
    const existing = blocksByFile.get(block.file) ?? [];
    existing.push(block);
    blocksByFile.set(block.file, existing);
  }

  let updatedCount = 0;

  for (const [filePath, blocks] of blocksByFile) {
    let content = readFileSync(filePath, 'utf-8');
    let offset = 0;

    // Sort blocks by startIndex to process in order
    const sortedBlocks = [...blocks].sort((a, b) => a.startIndex - b.startIndex);

    for (const block of sortedBlocks) {
      const outputs = compiledOutputs.get(outputKeyOf(block));
      if (!outputs) continue;

      // Build the key to look up: either "target" or "target:path"
      const outputKey = block.outputFile ? `${block.target}:${block.outputFile}` : block.target;
      const actualOutput = outputs.get(outputKey);
      if (!actualOutput) continue;

      // Build the new block content, preserving the file attribute if present
      const fileAttr = block.outputFile ? ` file="${block.outputFile}"` : '';
      const newBlock = `<!-- output:${block.target} for="${block.metaId}"${fileAttr} -->\n${block.fence}markdown\n${actualOutput.trim()}\n${block.fence}\n<!-- /output -->`;

      // Replace in content (accounting for previous replacements via offset)
      const adjustedStart = block.startIndex + offset;
      const adjustedEnd = block.endIndex + offset;
      content = content.slice(0, adjustedStart) + newBlock + content.slice(adjustedEnd);

      // Update offset for next replacement
      offset += newBlock.length - (block.endIndex - block.startIndex);
      updatedCount++;
    }

    writeFileSync(filePath, content);
  }

  return updatedCount;
}

// Reporting utilities

/**
 * Format an error with context.
 */
function formatError(error: ValidationError, rootDir: string): string {
  const relPath = relative(rootDir, error.file);
  const lines: string[] = [];

  lines.push(`${colors.bold(relPath)}:${error.line}:${error.column}`);
  lines.push(`  ${colors.red('error')} ${colors.gray(error.code)}: ${error.message}`);

  if (error.context) {
    lines.push('');
    lines.push(`  ${colors.gray(error.context)}`);
    // Add caret pointing to error position
    if (error.column > 0) {
      const padding = ' '.repeat(error.column - 1);
      lines.push(`  ${padding}${colors.red('^')}`);
    }
  }

  if (error.suggestion) {
    lines.push('');
    lines.push(`  ${colors.blue('Fix')}: ${error.suggestion}`);
  }

  return lines.join('\n');
}

/**
 * Format a snapshot diff.
 */
function formatSnapshotDiff(diff: SnapshotDiff, rootDir: string): string {
  const relPath = relative(rootDir, diff.file);
  const lines: string[] = [];

  lines.push(`${colors.bold(relPath)} (${diff.metaId}) - ${diff.target}`);
  lines.push('');

  if (diff.expected === '(no snapshot)') {
    lines.push(`  ${colors.yellow('Missing snapshot')} - run with --update-snapshots to create`);
  } else {
    // Show a simplified diff
    const expectedLines = diff.expected.split('\n').slice(0, 5);
    const actualLines = diff.actual.split('\n').slice(0, 5);

    lines.push(`  ${colors.red('Expected')} (first 5 lines):`);
    for (const line of expectedLines) {
      lines.push(`    ${colors.gray(line)}`);
    }

    lines.push('');
    lines.push(`  ${colors.green('Actual')} (first 5 lines):`);
    for (const line of actualLines) {
      lines.push(`    ${colors.gray(line)}`);
    }
  }

  return lines.join('\n');
}

/**
 * Format an output mismatch.
 */
function formatOutputMismatch(mismatch: OutputMismatch, rootDir: string): string {
  const relPath = relative(rootDir, mismatch.file);
  const lines: string[] = [];

  lines.push(`${colors.bold(relPath)}:${mismatch.line} (${mismatch.metaId}) - ${mismatch.target}`);
  lines.push(`  ${colors.red('Output mismatch')}`);
  lines.push('');

  if (mismatch.actual.startsWith('(no ')) {
    lines.push(`  ${colors.yellow(mismatch.actual)}`);
  } else {
    // Show a simplified diff
    const expectedLines = mismatch.expected.split('\n').slice(0, 5);
    const actualLines = mismatch.actual.split('\n').slice(0, 5);

    lines.push(`  ${colors.red('Expected')} (from docs, first 5 lines):`);
    for (const line of expectedLines) {
      lines.push(`    ${colors.gray(line)}`);
    }

    lines.push('');
    lines.push(`  ${colors.green('Actual')} (from compiler, first 5 lines):`);
    for (const line of actualLines) {
      lines.push(`    ${colors.gray(line)}`);
    }
  }

  lines.push('');
  lines.push(`  Run with ${colors.blue('--update-outputs')} to fix.`);

  return lines.join('\n');
}

/**
 * Print summary statistics.
 */
function printSummary(stats: ValidationStats): void {
  console.log('\n' + colors.bold('Summary'));
  console.log(`  Files processed: ${stats.filesProcessed}`);
  console.log(`  Code blocks found: ${stats.codeBlocksFound}`);
  if (stats.outputBlocksFound > 0) {
    console.log(`  Output blocks found: ${stats.outputBlocksFound}`);
  }

  if (stats.parseErrors > 0) {
    console.log(`  ${colors.red('Parse errors')}: ${stats.parseErrors}`);
  }
  if (stats.validationErrors > 0) {
    console.log(`  ${colors.yellow('Validation errors')}: ${stats.validationErrors}`);
  }
  if (stats.unboundNames > 0) {
    console.log(`  ${colors.red('Names without a value')}: ${stats.unboundNames}`);
  }
  if (stats.snapshotDiffs > 0) {
    console.log(`  ${colors.yellow('Snapshot differences')}: ${stats.snapshotDiffs}`);
  }
  if (stats.snapshotsUpdated > 0) {
    console.log(`  ${colors.green('Snapshots updated')}: ${stats.snapshotsUpdated}`);
  }
  if (stats.snapshotsRemoved > 0) {
    console.log(`  ${colors.green('Stale snapshots removed')}: ${stats.snapshotsRemoved}`);
  }
  if (stats.outputMismatches > 0) {
    console.log(`  ${colors.yellow('Output mismatches')}: ${stats.outputMismatches}`);
  }
  if (stats.outputsUpdated > 0) {
    console.log(`  ${colors.green('Outputs updated')}: ${stats.outputsUpdated}`);
  }

  const total = stats.parseErrors + stats.validationErrors + stats.unboundNames;
  if (total === 0 && stats.snapshotDiffs === 0 && stats.outputMismatches === 0) {
    console.log(`\n${colors.green('✓')} All documentation examples are valid!`);
  }
}

// Main

interface Options {
  check: boolean;
  updateSnapshots: boolean;
  updateOutputs: boolean;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const options: Options = {
    check: args.includes('--check'),
    updateSnapshots: args.includes('--update-snapshots'),
    updateOutputs: args.includes('--update-outputs'),
  };

  const rootDir = process.cwd();
  const docsDir = join(rootDir, DOCS_DIR);

  console.log(`\n${colors.bold('PromptScript Documentation Validator')}\n`);
  const mode = options.check
    ? 'check (CI)'
    : options.updateSnapshots
      ? 'update snapshots'
      : options.updateOutputs
        ? 'update outputs'
        : 'validate';
  console.log(`Mode: ${mode}`);
  console.log('');

  // Find all markdown files
  // The examples of the diagnostic codes page are wrong on purpose. A spec of the
  // cli package compiles them and expects their codes.
  const diagnosticsPage = join(docsDir, 'reference', 'diagnostics.md');
  const files = findMarkdownFiles(docsDir).filter((file) => file !== diagnosticsPage);
  files.push(join(rootDir, 'README.md'));

  const allErrors: ValidationError[] = [];
  const allDiffs: SnapshotDiff[] = [];
  const allOutputMismatches: OutputMismatch[] = [];
  const allOutputBlocks: OutputBlock[] = [];
  // Map of outputKeyOf() -> Map<target, output>
  const compiledOutputs = new Map<string, Map<string, string>>();
  const stats: ValidationStats = {
    filesProcessed: 0,
    codeBlocksFound: 0,
    parseErrors: 0,
    validationErrors: 0,
    unboundNames: 0,
    snapshotDiffs: 0,
    snapshotsUpdated: 0,
    snapshotsRemoved: 0,
    outputBlocksFound: 0,
    outputMismatches: 0,
    outputsUpdated: 0,
  };

  // Track valid snapshot directories for cleanup
  const validSnapshotDirs = new Set<string>();

  // Process each file
  for (const file of files) {
    if (!existsSync(file)) continue;
    stats.filesProcessed++;

    const blocks = extractCodeBlocks(file);
    stats.codeBlocksFound += blocks.length;

    // Extract output blocks from the file
    const outputBlocks = extractOutputBlocks(file);
    allOutputBlocks.push(...outputBlocks);
    stats.outputBlocksFound += outputBlocks.length;

    for (const block of blocks) {
      // Phase 1: Parse validation
      const parseErrors = parseCodeBlock(block);
      allErrors.push(...parseErrors);
      stats.parseErrors += parseErrors.length;

      // Phase 2: Semantic validation (only if parsing succeeded)
      let blockValidationErrors: ValidationError[] = [];
      if (parseErrors.length === 0) {
        blockValidationErrors = validateCodeBlock(block);
        allErrors.push(...blockValidationErrors);
        stats.validationErrors += blockValidationErrors.length;
      }

      // Phase 3: Compile and store outputs (for snapshot comparison and output validation)
      if (
        parseErrors.length === 0 &&
        blockValidationErrors.length === 0 &&
        block.metaId &&
        !block.isTemplate
      ) {
        const outputs = await compileCodeBlock(block);
        if (outputs && outputs.size > 0) {
          // Store outputs for output block validation
          compiledOutputs.set(outputKeyOf(block), outputs);

          const unbound = unboundNameErrors(block, outputs, rootDir);
          allErrors.push(...unbound);
          stats.unboundNames += unbound.length;

          // Track valid snapshot directory for this block
          const snapshotDir = getSnapshotDir(block, rootDir);
          validSnapshotDirs.add(snapshotDir);

          if (options.updateSnapshots) {
            const updated = updateSnapshots(block, outputs, rootDir);
            stats.snapshotsUpdated += updated;
          } else {
            const diffs = compareSnapshots(block, outputs, rootDir);
            allDiffs.push(...diffs);
            stats.snapshotDiffs += diffs.length;
          }
        }
      }
    }
  }

  // Phase 3.5: Clean up stale snapshots (only in update mode)
  if (options.updateSnapshots) {
    const removed = cleanStaleSnapshots(validSnapshotDirs, rootDir);
    stats.snapshotsRemoved = removed;
  }

  // Phase 4: Validate or update output blocks
  if (allOutputBlocks.length > 0) {
    if (options.updateOutputs) {
      const updated = updateOutputBlocks(allOutputBlocks, compiledOutputs);
      stats.outputsUpdated = updated;
    } else {
      const mismatches = validateOutputBlocks(allOutputBlocks, compiledOutputs);
      allOutputMismatches.push(...mismatches);
      stats.outputMismatches = mismatches.length;
    }
  }

  // Print errors
  if (allErrors.length > 0) {
    console.log(colors.bold('Errors:\n'));
    for (const error of allErrors) {
      console.log(formatError(error, rootDir));
      console.log('');
    }
  }

  // Print snapshot diffs (not in update mode)
  if (allDiffs.length > 0 && !options.updateSnapshots) {
    console.log(colors.bold('Snapshot Differences:\n'));
    for (const diff of allDiffs) {
      console.log(formatSnapshotDiff(diff, rootDir));
      console.log('');
    }
  }

  // Print output mismatches (not in update mode)
  if (allOutputMismatches.length > 0 && !options.updateOutputs) {
    console.log(colors.bold('Output Mismatches:\n'));
    for (const mismatch of allOutputMismatches) {
      console.log(formatOutputMismatch(mismatch, rootDir));
      console.log('');
    }
  }

  // Print summary
  printSummary(stats);

  // Exit with error code in check mode
  // Note: Currently lenient - only fail on snapshot/output diffs and names without a value, not parse errors
  // This allows CI to pass while documentation errors are being fixed
  // TODO: Make stricter once all documentation is fixed
  if (options.check) {
    const hasSnapshotDiffs = stats.snapshotDiffs > 0;
    const hasOutputMismatches = stats.outputMismatches > 0;
    const hasUnboundNames = stats.unboundNames > 0;
    if (hasSnapshotDiffs || hasOutputMismatches || hasUnboundNames) {
      if (hasUnboundNames) {
        console.log(`\n${colors.red('✗')} An example prints a {{name}} which has no value.`);
      }
      if (hasSnapshotDiffs) {
        console.log(
          `\n${colors.red('✗')} Snapshot validation failed. Run with --update-snapshots to update.`
        );
      }
      if (hasOutputMismatches) {
        console.log(
          `\n${colors.red('✗')} Output validation failed. Run with --update-outputs to update.`
        );
      }
      process.exit(1);
    }
    if (stats.parseErrors > 0 || stats.validationErrors > 0) {
      console.log(
        `\n${colors.yellow('⚠')} ${stats.parseErrors + stats.validationErrors} parse/validation errors found (not blocking CI).`
      );
    }
  }

  console.log('');
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
