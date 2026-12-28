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
  /** The server which it talks to. */
  readonly host?: string;
  /** The folder which the server serves, when it is known. */
  readonly workspace?: string;
  /** The page has the files of another connection now. Changes still reach this server. */
  readonly isClosed?: boolean;
  close?(): void;
}

/** `changed` and `exists` mean that the disk has a text which the request did not expect. */
export type ChangeFailure =
  'unreachable' | 'read-only' | 'refused' | 'missing' | 'changed' | 'exists' | 'failed';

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
