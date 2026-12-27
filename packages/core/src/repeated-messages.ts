import type { SourceLocation } from './types/index.js';

/** What makes two messages of a compile the same for its reader. */
export interface LocatedMessage {
  ruleId: string;
  message: string;
  location?: SourceLocation;
}

/**
 * The messages without a second one of the same rule, text and place. Two
 * targets give the same warning when they write the same file, such as claude
 * and grok.
 */
export function withoutRepeated<T extends LocatedMessage>(messages: readonly T[]): T[] {
  const byKey = new Map<string, T>();
  for (const message of messages) {
    const { ruleId, location } = message;
    // Listed one by one, because the order of the fields of a location can differ
    const place = location && [location.file, location.line, location.column, location.offset];
    const key = JSON.stringify([ruleId, message.message, place]);
    if (!byKey.has(key)) byKey.set(key, message);
  }
  return [...byKey.values()];
}
