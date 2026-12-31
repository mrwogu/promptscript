/** What the diagnostics of one file know about the file. */
export interface FileFacts {
  /** The file has `@inherit`, `@use` or `@extend`, so a part of it can come from another file. */
  imports: boolean;
  inherits: boolean;
  hasMeta: boolean;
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
  PS015: { name: 'skill-params', runs: 'file' },
  PS016: {
    name: 'skill-dependencies',
    runs: 'file',
    skip: (message) => message.includes('does not exist'),
    why: 'the required skill can be in another file or folder',
  },
  PS017: { name: 'skill-contracts', runs: 'file' },
  PS018: { name: 'syntax-version-compat', runs: 'file' },
  PS019: { name: 'unknown-block-name', runs: 'file' },
  PS020: { name: 'duplicate-skills', runs: 'file' },
  PS021: { name: 'use-block-filter', runs: 'file' },
  PS022: { name: 'circular-guard-requires', runs: 'file' },
  PS023: { name: 'valid-examples', runs: 'file' },
  PS024: {
    name: 'valid-guard-requires',
    runs: 'file',
    skip: (message) => message.includes('does not exist'),
    why: 'the required guard can be in another file',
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
  PS033: { name: 'valid-agent-config', runs: 'file' },
  PS034: {
    name: 'valid-hooks',
    runs: 'file',
    skip: missingPartWhenImporting(/missing required|exactly one of/),
    why: 'an imported hook can have the missing field',
  },
  PS035: {
    name: 'valid-mcp-servers',
    runs: 'file',
    skip: missingPartWhenImporting(/missing required|requires "/),
    why: 'an imported server can have the missing field',
  },
  PS036: { name: 'valid-plugins', runs: 'file' },
  PS037: { name: 'valid-section-headers', runs: 'file' },
  PS038: { name: 'valid-block-shape', runs: 'file' },
  PS039: { name: 'agent-namespaces', runs: 'file' },
  PS040: { name: 'import-excludes', runs: 'project', why: 'needs the lockfile and the config' },
  PS041: { name: 'valid-model-reference', runs: 'file' },
  PS042: {
    name: 'valid-prompt-definition',
    runs: 'file',
    skip: (message) => message.includes('which the resolved program does not have'),
    why: 'a composed block can be in another file',
  },
  PS043: {
    name: 'unresolved-prompt-slot',
    runs: 'file',
    skip: whenImporting,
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
    runs: 'project',
    why: 'parameters are bound by the file which imports this one',
  },
  PS046: { name: 'slot-in-system-message', runs: 'file' },
  PS047: { name: 'governance-values', runs: 'project', why: 'needs `governance` of the config' },
  PS048: { name: 'duplicate-blocks', runs: 'file' },
  PS049: {
    name: 'skill-without-content',
    runs: 'project',
    why: 'the resolver finds the SKILL.md of a skill',
  },
};
