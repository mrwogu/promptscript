import { PSError } from '@promptscript/core';

export interface FileListEntry {
  path: string;
  size: number;
  modified: string;
}

export interface FileProvider {
  listFiles(): Promise<FileListEntry[]>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  createFile(path: string, content: string): Promise<void>;
  deleteFile(path: string): Promise<void>;
  readonly isReadOnly: boolean;
  /** The connection which this provider stands for has ended. */
  readonly isClosed?: boolean;
  /** Do not pass on any answer which still comes. */
  close?(): void;
}

export type ChangeFailure = 'unreachable' | 'read-only' | 'refused' | 'missing' | 'failed';

/** A read or a change of a file which the server did not do. */
export class FileChangeError extends PSError {
  constructor(
    message: string,
    readonly reason: ChangeFailure,
    /** What the server or the browser said. */
    readonly detail: string
  ) {
    super(message, 'FILE_CHANGE');
    this.name = 'FileChangeError';
  }
}

/** Whether the request belongs to a connection which has ended. */
export function isClosed(error: unknown): boolean {
  return (error as Error).name === 'AbortError';
}
