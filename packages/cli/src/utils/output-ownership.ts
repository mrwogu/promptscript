import {
  hasMarkerHeader,
  isMarkedTomlPath,
  isUneditedGeneratedFile,
  COMMENT_MARKER_SOURCE,
  MARKER_SOURCE,
  MARKER_STAMP,
} from '@promptscript/core';
import {
  isCodexConfigPath,
  isHookOutputPath,
  isPromptScriptOwnedHookOutput,
} from './managed-output-cleanup.js';
import { hasPromptBundleSchemaLine, isUneditedPromptBundle } from './prompt-bundle-ownership.js';

/**
 * Whether a file has a marker in the header. A file which only mentions a marker, in a
 * sentence or in an example, has none.
 */
export function hasPromptScriptMarker(content: string): boolean {
  return hasMarkerHeader(content);
}

// Older releases wrote no source
const FIRST_KEY_MARKER = new RegExp(
  `^---\n# promptscript-generated: ${MARKER_STAMP}${MARKER_SOURCE}\n`
);
// The oldest releases wrote it below the frontmatter
const BODY_MARKER = new RegExp(
  String.raw`^(?:---\n(?:(?!---\n)[^\n]*\n)*---\n\n*)?<!-- PromptScript ` +
    `${MARKER_STAMP}${COMMENT_MARKER_SOURCE} - do not edit -->(?:\n|$)`
);

/** Whether a SKILL.md has the whole marker in a place where compile writes it. */
export function isMarkedSkillFile(content: string): boolean {
  const text = content.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  return FIRST_KEY_MARKER.test(text) || BODY_MARKER.test(text);
}

export function isPromptScriptOwnedOutput(path: string, content: string): boolean {
  // Only the header counts: hook commands in this file carry a marker too
  if (isCodexConfigPath(path)) return isUneditedGeneratedFile(content);
  if (isHookOutputPath(path)) {
    return isPromptScriptOwnedHookOutput(path, content);
  }
  // Only the first line counts: a string further down may quote a marker
  if (isMarkedTomlPath(path)) return hasMarkerHeader(content);
  // A bundle has no comment: its hash tells whether it was edited
  if (path.endsWith('.json') && hasPromptBundleSchemaLine(content)) {
    return isUneditedPromptBundle(content);
  }
  return hasPromptScriptMarker(content);
}

/** What `compile --check` and `diff --check` say about files compile does not overwrite. */
export function formatKeptFilesHint(count: number): string {
  return (
    `prs compile does not overwrite ${count} of them, which are not ` +
    'marked as generated: delete them or run prs compile --force.'
  );
}

/** What `compile --check` and `diff --check` say about stale files compile keeps. */
export function formatEditedStaleHint(count: number): string {
  return (
    `${count} stale file(s) kept, because they were edited after they were generated. ` +
    'Delete them or move them to another place, then run prs compile.'
  );
}
