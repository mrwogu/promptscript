/** What the diagnostics of one file know about the file. */
export interface FileFacts {
  /** The file has `@inherit`, `@use` or `@extend`, so a part of it can come from another file. */
  imports: boolean;
  inherits: boolean;
  hasMeta: boolean;
  /** Names which `params` of `@meta` binds. */
  params: ReadonlySet<string>;
  /** The file has the name of the default entry file. */
  isProjectFile: boolean;
}

export interface RuleReading {
  name: string;
  /** `file` runs on one file, `project` needs the resolved project or its config. */
  runs: 'file' | 'project';
  /** Findings of a `file` rule which another file could make wrong. */
  skip?: (message: string, facts: FileFacts) => boolean;
  /** Why the rule is limited or off. */
  why?: string;
}

const whenImporting = (_message: string, facts: FileFacts): boolean => facts.imports;

const missingPartWhenImporting =
  (pattern: RegExp) =>
  (message: string, facts: FileFacts): boolean =>
    facts.imports && pattern.test(message);

/** Findings which the model catalog decides, and the project can change the catalog. */
const FROM_CATALOG = /is a floating alias| rejects (?:temperature|topP|topK)/;

const missingPromptPart = missingPartWhenImporting(
  /is required|needs |an enum without options|is a list without items/
);

/**
 * Every rule of the validator, and whether the editor can run it on one file.
 * A spec fails when the validator has a rule which is not here.
 */
export const RULE_READINGS: Readonly<Record<string, RuleReading>> = {
  PS001: {
    name: 'required-meta-id',
    runs: 'file',
    skip: (_message, facts) => facts.inherits || (!facts.hasMeta && !facts.isProjectFile),
    why: 'a parent can give the id, and a fragment has no @meta',
  },
  PS002: {
    name: 'required-meta-syntax',
    runs: 'file',
    skip: (_message, facts) => facts.inherits,
    why: 'a parent can give the syntax version',
  },
  PS003: { name: 'valid-semver', runs: 'file' },
  PS004: { name: 'required-guards', runs: 'project', why: 'the list is in promptscript.yaml' },
  PS005: { name: 'blocked-patterns', runs: 'file' },
  PS006: { name: 'valid-path', runs: 'file' },
  PS007: { name: 'deprecated', runs: 'file' },
  PS008: {
    name: 'empty-block',
    runs: 'file',
    skip: whenImporting,
    why: 'an imported file can fill the block',
  },
  PS009: { name: 'valid-params', runs: 'file' },
  PS010: { name: 'suspicious-urls', runs: 'file' },
  PS011: { name: 'authority-injection', runs: 'file' },
  PS012: { name: 'obfuscated-content', runs: 'file' },
  PS013: { name: 'path-traversal', runs: 'file' },
  PS014: { name: 'unicode-security', runs: 'file' },
  PS015: {
    name: 'skill-params',
    runs: 'file',
    skip: missingPartWhenImporting(/no options defined/),
    why: 'a parent can give the options',
  },
  PS016: {
    name: 'skill-dependencies',
    runs: 'file',
    skip: (message) => message.includes('does not exist'),
    why: 'the required skill can be in another file or folder',
  },
  PS017: {
    name: 'skill-contracts',
    runs: 'file',
    skip: missingPartWhenImporting(/no options defined/),
    why: 'a parent can give the options',
  },
  PS018: { name: 'syntax-version-compat', runs: 'file' },
  PS019: { name: 'unknown-block-name', runs: 'file' },
  PS020: { name: 'duplicate-skills', runs: 'file' },
  PS021: { name: 'use-block-filter', runs: 'file' },
  PS022: { name: 'circular-guard-requires', runs: 'file' },
  PS023: {
    name: 'valid-examples',
    runs: 'file',
    skip: missingPartWhenImporting(/missing required|has an empty/),
    why: 'a parent can give the missing text',
  },
  PS024: {
    name: 'valid-guard-requires',
    runs: 'file',
    skip: (message, facts) =>
      message.includes('does not exist') || (facts.imports && message.includes('is not a guard')),
    why: 'the required guard, or what makes it a guard, can be in another file',
  },
  PS025: { name: 'valid-skill-references', runs: 'file' },
  PS026: {
    name: 'safe-reference-content',
    runs: 'project',
    why: 'reads the reference files which the resolver loads',
  },
  PS027: { name: 'valid-skill-composition', runs: 'file' },
  PS028: { name: 'valid-append-negation', runs: 'file' },
  PS029: { name: 'valid-sealed-property', runs: 'file' },
  PS030: { name: 'policy-compliance', runs: 'project', why: 'policies are in promptscript.yaml' },
  PS031: { name: 'reference-integrity', runs: 'project', why: 'needs the lockfile' },
  PS032: { name: 'valid-skill-resources', runs: 'file' },
  PS033: {
    name: 'valid-agent-config',
    runs: 'file',
    skip: missingPartWhenImporting(/can not be empty|must not be empty|must name its tools/),
    why: 'a parent can add to the list',
  },
  PS034: {
    name: 'valid-hooks',
    runs: 'file',
    skip: missingPartWhenImporting(
      /missing required|exactly one of|script path must|interpreter is required|must not be empty/
    ),
    why: 'an imported hook can have the missing part',
  },
  PS035: {
    name: 'valid-mcp-servers',
    runs: 'file',
    skip: missingPartWhenImporting(
      /missing required|requires "|must be a non-empty array|must have "fromEnv"|no tool in common/
    ),
    why: 'an imported server can have the missing part',
  },
  PS036: { name: 'valid-plugins', runs: 'file' },
  PS037: { name: 'valid-section-headers', runs: 'file' },
  PS038: { name: 'valid-block-shape', runs: 'file' },
  PS039: { name: 'agent-namespaces', runs: 'file' },
  PS040: { name: 'import-excludes', runs: 'project', why: 'needs the lockfile and the config' },
  PS041: {
    name: 'valid-model-reference',
    runs: 'project',
    why: 'the model catalog of the project is in promptscript.yaml',
  },
  PS042: {
    name: 'valid-prompt-definition',
    runs: 'file',
    skip: (message, facts) =>
      FROM_CATALOG.test(message) ||
      message.includes('which the resolved program does not have') ||
      missingPromptPart(message, facts),
    why:
      'a composed block or a missing field can be in another file, and floating aliases ' +
      'and sampling parameters depend on the model catalog of the project',
  },
  PS043: {
    name: 'unresolved-prompt-slot',
    runs: 'file',
    skip: missingPartWhenImporting(/which is not declared/),
    why: 'an imported prompt can declare the input',
  },
  PS044: {
    name: 'unused-prompt-declaration',
    runs: 'file',
    skip: whenImporting,
    why: 'an imported prompt text can use the input',
  },
  PS045: {
    name: 'unresolved-template-variable',
    runs: 'file',
    skip: (message, facts) =>
      facts.imports || facts.params.has(message.slice(2, message.indexOf('}}'))),
    why: 'an imported file can bind the variable, and `params` of this file binds its names',
  },
  PS046: { name: 'slot-in-system-message', runs: 'file' },
  PS047: { name: 'governance-values', runs: 'project', why: 'needs `governance` of the config' },
  PS048: { name: 'duplicate-blocks', runs: 'file' },
  PS049: {
    name: 'skill-without-content',
    runs: 'project',
    why: 'the resolver finds the SKILL.md of a skill',
  },
  PS051: {
    name: 'valid-only-for',
    runs: 'file',
    skip: (message) => message.includes('unknown target'),
    why: 'promptscript.yaml can add target names',
  },
};
