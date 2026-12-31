/**
 * Core types, errors, and utilities for the PromptScript toolchain.
 *
 * This package provides the foundational types and comprehensive error handling classes
 * used across the entire PromptScript ecosystem. It includes:
 *
 * - **Common Types**: AST interfaces, configuration schemas, and shared type definitions.
 * - **Error Handling**: A hierarchy of typed errors (`PSError`) for precise exception management.
 * - **Utilities**: Shared helper functions for path manipulation and validation.
 *
 * @packageDocumentation
 */

// Types
export * from './types/index.js';

// Errors
export * from './errors/index.js';

// Utilities
export * from './utils/index.js';
export * from './import-reference.js';

// Logger
export * from './logger.js';

// Template interpolation
export * from './template.js';
export { FilledText } from './filled-text.js';

// Canonical AST compatibility layer
export * from './canonical-ast.js';
export * from './provenance.js';
export * from './provenance-history.js';
export * from './extension-provenance.js';
export * from './skill-references.js';
export * from './skill-internal-keys.js';
export * from './shortcut-extend.js';
export * from './skill-extend.js';
export * from './skill-layers.js';
export * from './equal-skills.js';
export * from './file-origin.js';
export * from './guard-requires.js';
export * from './only-for.js';
export * from './value-fields.js';
export * from './provenance-files.js';
export * from './block-merge.js';
export * from './block-shapes.js';
export * from './editor-catalogue.js';
export * from './block-aliases.js';
export * from './block-override.js';
export * from './skill-seals.js';
export * from './block-import.js';
export * from './prompt-definitions.js';
export * from './prompt-bundle-hash.js';
export * from './url-rules.js';
export * from './agent-names.js';
export * from './mcp-server.js';
export * from './repeated-messages.js';
export * from './inline-uses.js';
export * from './presentation.js';

// Syntax version registry
export * from './syntax-versions.js';
export * from './section-registry.js';

// Target catalog
export * from './target-catalog.js';
export * from './target-capabilities.js';
export * from './target-filters.js';

// Agent field capability matrix
export * from './agent-capabilities.js';

// Model catalog
export * from './model-catalog.js';
export * from './model-drift.js';
export * from './model-profiles.js';

// Hook capabilities
export * from './hook-capabilities.js';

// Git timeout classification
export * from './git-timeout.js';

// Shared output planning
export * from './structured-output.js';
export * from './output-plan.js';

// Output resource classification
export * from './output-resources.js';

// Composed skill rendering
export * from './skill-phase.js';
export * from './skill-composition.js';
export * from './skill-list-places.js';
