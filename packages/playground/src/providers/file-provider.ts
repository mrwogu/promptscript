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
}

export type ChangeFailure = 'unreachable' | 'read-only' | 'refused' | 'failed';

/** A file change which did not reach the disk. */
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
