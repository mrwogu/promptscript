import { existsSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';
import {
  isTextContent,
  type Block,
  type ObjectContent,
  type Program,
  type ProvenanceTrace,
  type SourceLocation,
  type Value,
} from '@promptscript/core';
import type { InspectOptions } from '../types.js';
import { CONFIG_FILES, loadEffectiveConfig } from '../config/loader.js';
import { ConsoleOutput, createSpinner } from '../output/console.js';
import { createProjectResolver } from '../utils/project-resolver.js';
import {
  collectResolverWarnings,
  printableWarning,
  printResolverWarnings,
} from '../utils/resolver-warnings.js';

/** An error of the resolver, as the JSON output has it. */
interface Diagnostic {
  readonly message: string;
  readonly location?: SourceLocation;
}

interface LayerTraceEntry {
  property: string;
  source: string;
  strategy: string;
  action: string;
}

/** The file which declares a skill. The position of a text can be of an extension. */
function declaringFile(
  name: string,
  skill: Value,
  block: Block,
  provenance: ProvenanceTrace
): string {
  if (isTextContent(skill)) {
    const entry = provenance.entries.find(({ path }) => path === `skills.${name}`);
    return (entry?.source ?? skill.loc).file;
  }
  const { __baseSource: source } = skill as Record<string, unknown>;
  return typeof source === 'string' ? source : (block.loc?.file ?? '<unknown>');
}

/** Print the errors of the resolver on stderr, each one with its place. */
function printErrors(errors: readonly Diagnostic[]): void {
  for (const { message, location } of errors) {
    ConsoleOutput.error(printableWarning(message));
    if (location) console.error(`    at ${location.file}:${location.line}:${location.column}`);
  }
}

/**
 * Print a skill of the resolved project.
 *
 * @returns Whether the project has the skill
 */
function showSkill(
  skillName: string,
  options: InspectOptions,
  ast: Program,
  provenance: ProvenanceTrace,
  diagnostics: readonly Diagnostic[]
): boolean {
  // Find @skills block
  const skillsBlock = ast.blocks.find((b) => b.name === 'skills');
  if (!skillsBlock || skillsBlock.content.type !== 'ObjectContent') {
    ConsoleOutput.error('No @skills block in resolved output');
    process.exitCode = 1;
    return false;
  }

  const content = skillsBlock.content as ObjectContent;
  const availableSkills = Object.keys(content.properties);

  // Find the target skill
  const skillValue = content.properties[skillName];
  if (
    !skillValue ||
    typeof skillValue !== 'object' ||
    skillValue === null ||
    Array.isArray(skillValue)
  ) {
    ConsoleOutput.error(
      `Skill '${skillName}' not found. Available skills: ${availableSkills.join(', ')}`
    );
    process.exitCode = 1;
    return false;
  }

  const skill = skillValue as Record<string, unknown>;
  const trace = (
    Array.isArray(skill['__layerTrace']) ? skill['__layerTrace'] : []
  ) as LayerTraceEntry[];
  const sealed = Array.isArray(skill['sealed'])
    ? (skill['sealed'] as string[])
    : skill['sealed'] === true
      ? ['(all replace)']
      : [];
  const composedFrom = Array.isArray(skill['__composedFrom']) ? skill['__composedFrom'] : null;
  const baseSource = declaringFile(skillName, skillValue, skillsBlock, provenance);

  if (options.format === 'json') {
    outputJson(skillName, skill, trace, sealed, composedFrom, baseSource, diagnostics);
  } else if (options.layers) {
    outputLayers(skillName, skill, trace, sealed, baseSource);
  } else {
    outputProperties(skillName, skill, trace, sealed, baseSource);
  }
  return true;
}

/**
 * `prs inspect <skill-name>` — show per-property provenance for a skill.
 */
export async function inspectCommand(skillName: string, options: InspectOptions): Promise<void> {
  const isJson = options.format === 'json';
  const collected = collectResolverWarnings();
  const spinner = isJson ? createSpinner('').stop() : createSpinner('Resolving...').start();

  try {
    const projectRoot = options.cwd ? resolve(options.cwd) : process.cwd();
    const configPath = options.config
      ? resolve(projectRoot, options.config)
      : options.cwd
        ? CONFIG_FILES.map((file) => resolve(projectRoot, file)).find((file) => existsSync(file))
        : undefined;
    if (options.cwd && !configPath) {
      throw new Error(`No PromptScript configuration found in ${projectRoot}. Run: prs init`);
    }

    const config = await loadEffectiveConfig(configPath);
    const resolver = await createProjectResolver(config, projectRoot, collected.logger);
    const entryPath = resolve(projectRoot, config.input?.entry ?? '.promptscript/project.prs');
    if (!existsSync(entryPath)) {
      spinner.stop();
      ConsoleOutput.error(`Entry file not found: ${entryPath}`);
      process.exitCode = 1;
      return;
    }

    const result = await resolver.resolve(entryPath);

    if (!result.ast) {
      spinner.stop();
      ConsoleOutput.error('Resolution failed');
      printErrors(result.errors);
      process.exitCode = 1;
      return;
    }

    spinner.stop();
    if (result.errors.length > 0) process.exitCode = 1;
    const diagnostics = result.errors.map(({ message, location }): Diagnostic => ({
      message,
      ...(location
        ? { location: { ...location, file: relative(projectRoot, location.file) } }
        : {}),
    }));
    const isShown = showSkill(skillName, options, result.ast, result.provenance, diagnostics);
    // JSON output has the errors in a field
    if (!isShown || !isJson) printErrors(result.errors);
  } catch (error) {
    spinner.stop();
    ConsoleOutput.error(
      `Inspect failed: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exitCode = 1;
  } finally {
    printResolverWarnings(collected.list(), { stderr: true });
  }
}

function summarizeValue(val: unknown): string {
  if (val === undefined || val === null) return '(empty)';
  if (typeof val === 'string') {
    return val.length > 40 ? `"${val.slice(0, 37)}..."` : `"${val}"`;
  }
  if (typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) return `${val.length} items`;
  if (typeof val === 'object' && val !== null) {
    if (isTextContent(val)) return `(${val.value.split('\n').length} lines)`;
    return `{${Object.keys(val).length} keys}`;
  }
  return String(val);
}

function shortPath(source: string): string {
  return basename(source);
}

function getPropertySource(
  propName: string,
  trace: LayerTraceEntry[],
  baseSource: string
): { source: string; strategy: string } {
  for (let i = trace.length - 1; i >= 0; i--) {
    if (trace[i]!.property === propName) {
      return { source: trace[i]!.source, strategy: trace[i]!.strategy };
    }
  }
  return { source: baseSource, strategy: 'base' };
}

const INTERNAL_KEYS = new Set(['type', 'loc', 'properties', 'composedFrom']);

/** Whether a key is resolver data and not a property which an author wrote. */
function isInternalKey(key: string): boolean {
  return key.startsWith('__') || INTERNAL_KEYS.has(key);
}

function outputProperties(
  skillName: string,
  skill: Record<string, unknown>,
  trace: LayerTraceEntry[],
  sealed: string[],
  baseSource: string
): void {
  console.log(`\nSkill: ${skillName}\n`);

  const sealedSet = new Set(sealed);

  for (const [key, val] of Object.entries(skill)) {
    if (isInternalKey(key)) continue;

    const { source, strategy } = getPropertySource(key, trace, baseSource);
    const isSealed = sealedSet.has(key) || (skill['sealed'] === true && strategy === 'base');
    const tag = isSealed ? '[sealed]' : strategy !== 'base' ? `[${strategy}]` : '';
    const summary = summarizeValue(val);

    console.log(
      `  ${key.padEnd(18)} ${summary.padEnd(30)} ${tag.padEnd(10)} <- ${shortPath(source)}`
    );
  }

  console.log('');
}

function outputLayers(
  skillName: string,
  skill: Record<string, unknown>,
  trace: LayerTraceEntry[],
  sealed: string[],
  baseSource: string
): void {
  const layers = new Map<string, LayerTraceEntry[]>();
  for (const entry of trace) {
    const existing = layers.get(entry.source) ?? [];
    existing.push(entry);
    layers.set(entry.source, existing);
  }

  const totalLayers = 1 + layers.size;
  console.log(`\nSkill: ${skillName} (${totalLayers} layer${totalLayers > 1 ? 's' : ''})\n`);

  // Layer 1: base
  console.log(`Layer 1 -- ${shortPath(baseSource)} (base)`);
  for (const [key, val] of Object.entries(skill)) {
    if (isInternalKey(key)) continue;
    const hasTraceEntry = trace.some((t) => t.property === key);
    if (!hasTraceEntry) {
      console.log(`  + ${key}: ${summarizeValue(val)}`);
    }
  }
  if (sealed.length > 0) {
    console.log(`  + sealed: [${sealed.join(', ')}]`);
  }
  console.log('');

  // Extension layers
  let layerNum = 2;
  for (const [source, entries] of layers) {
    console.log(`Layer ${layerNum} -- ${shortPath(source)} (@extend)`);
    for (const entry of entries) {
      const symbol = entry.action === 'replaced' ? '~' : entry.action === 'negated' ? '-' : '+';
      console.log(`  ${symbol} ${entry.property}: ${entry.action}`);
    }
    console.log('');
    layerNum++;
  }
}

function outputJson(
  skillName: string,
  skill: Record<string, unknown>,
  trace: LayerTraceEntry[],
  sealed: string[],
  composedFrom: unknown,
  baseSource: string,
  diagnostics: readonly Diagnostic[]
): void {
  const layers = new Map<string, LayerTraceEntry[]>();
  for (const entry of trace) {
    const existing = layers.get(entry.source) ?? [];
    existing.push(entry);
    layers.set(entry.source, existing);
  }

  const properties: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(skill)) {
    if (isInternalKey(key)) continue;
    const { source, strategy } = getPropertySource(key, trace, baseSource);
    properties[key] = {
      value: summarizeValue(val),
      source: shortPath(source),
      strategy,
      sealed: sealed.includes(key),
    };
  }

  const output = {
    skill: skillName,
    baseSource: shortPath(baseSource),
    layers: Array.from(layers.entries()).map(([source, changes]) => ({
      source: shortPath(source),
      type: 'extend',
      changes,
    })),
    properties,
    sealed,
    composedFrom: composedFrom ?? null,
    diagnostics,
  };

  console.log(JSON.stringify(output, null, 2));
}
