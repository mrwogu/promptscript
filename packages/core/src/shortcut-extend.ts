import type { Logger } from './logger.js';
import type { Block, SourceLocation, Value } from './types/index.js';
import { isNodeOfType } from './utils/content-nodes.js';

function entries(block: Block): Record<string, Value> {
  const { content } = block;
  return content.type === 'ObjectContent' || content.type === 'MixedContent'
    ? content.properties
    : {};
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
    if (typeof value !== 'object' || isText(value) || !isText(merged[name])) continue;
    logger?.warn(
      `@extend at ${loc.file}:${loc.line} replaces the fields of shortcut "${name}" with a text.`
    );
  }
}
