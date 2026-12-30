import type { Logger } from './logger.js';
import type { Block, SourceLocation, Value } from './types/index.js';
import { isNodeOfType, isParserNode } from './utils/content-nodes.js';

function entries(block: Block): Record<string, Value> {
  const { content } = block;
  return content.type === 'ObjectContent' || content.type === 'MixedContent'
    ? content.properties
    : {};
}

/** Whether the value has fields of the author. A list, `null` and a placeholder have none. */
function hasFields(value: Value): boolean {
  if (isNodeOfType(value, 'MixedContent')) return true;
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !isParserNode(value)
  );
}

function isText(value: Value | undefined): boolean {
  return typeof value === 'string' || isNodeOfType(value, 'TextContent');
}

/**
 * Warn when an `@extend` turns a shortcut with fields, such as `prompt` and `content`, into a
 * text. A text is a valid shortcut, so no rule can tell from the result.
 *
 * @internal Shared by the resolvers.
 */
export function warnAboutReplacedShortcuts(
  before: Block,
  after: Block,
  loc: SourceLocation,
  logger?: Pick<Logger, 'warn'>
): void {
  if (before.name !== 'shortcuts' && before.name !== 'commands') return;
  const merged = entries(after);
  for (const [name, value] of Object.entries(entries(before))) {
    if (!hasFields(value) || !isText(merged[name])) continue;
    logger?.warn(
      `@extend at ${loc.file}:${loc.line} replaces the fields of shortcut "${name}" with a text.`
    );
  }
}
