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
    const key = JSON.stringify([message.ruleId, message.message, message.location]);
    if (!byKey.has(key)) byKey.set(key, message);
  }
  return [...byKey.values()];
}
