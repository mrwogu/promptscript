export interface FileWatchEvent {
  type: 'file:changed' | 'file:created' | 'file:deleted';
  path: string;
}

/** A watch event, or the news that events were lost with the connection. */
export type FileEvent = FileWatchEvent | { type: 'resync' };
