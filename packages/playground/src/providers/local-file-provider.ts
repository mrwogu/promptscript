import {
  FileChangeError,
  type ChangeFailure,
  type FileProvider,
  type FileListEntry,
} from './file-provider';

/**
 * Encode each path segment with encodeURIComponent while preserving `/` separators.
 * This prevents characters like `#`, `?`, and `%` from breaking the URL.
 */
function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** The error text of the server, or the status when it sent none. */
async function errorText(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    return data.error ?? res.statusText;
  } catch {
    return res.statusText;
  }
}

export class LocalFileProvider implements FileProvider {
  private baseUrl: string;
  readonly isReadOnly: boolean;
  private readonly ending = new AbortController();

  constructor(serverHost: string, readOnly: boolean = false) {
    const protocol = serverHost.endsWith(':443') ? 'https' : 'http';
    this.baseUrl = `${protocol}://${serverHost}`;
    this.isReadOnly = readOnly;
  }

  get isClosed(): boolean {
    return this.ending.signal.aborted;
  }

  close(): void {
    this.ending.abort();
  }

  async listFiles(): Promise<FileListEntry[]> {
    const res = await fetch(`${this.baseUrl}/api/files`);
    if (!res.ok) throw new Error(`Failed to list files: ${res.statusText}`);
    const data = (await res.json()) as { files: FileListEntry[] };
    return data.files;
  }

  async readFile(path: string): Promise<string> {
    const res = await fetch(`${this.baseUrl}/api/files/${encodePath(path)}`);
    if (res.status === 404) {
      throw new FileChangeError('Failed to read file: not found', 'missing', 'File not found');
    }
    if (!res.ok) throw new Error(`Failed to read file: ${res.statusText}`);
    const data = (await res.json()) as { content: string };
    this.ending.signal.throwIfAborted();
    return data.content;
  }

  async writeFile(path: string, content: string): Promise<void> {
    await this.change('Failed to write file', path, 'PUT', content);
  }

  async createFile(path: string, content: string): Promise<void> {
    await this.change('Failed to create file', path, 'POST', content);
  }

  async deleteFile(path: string): Promise<void> {
    await this.change('Failed to delete file', path, 'DELETE');
  }

  private async change(
    failure: string,
    path: string,
    method: 'PUT' | 'POST' | 'DELETE',
    content?: string
  ): Promise<void> {
    const fail = (reason: ChangeFailure, detail: string): FileChangeError =>
      new FileChangeError(`${failure}: ${detail}`, reason, detail);

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/files/${encodePath(path)}`, {
        method,
        ...(content !== undefined && {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content }),
        }),
      });
    } catch {
      // The browser gives no reason, so ask the server whether it is there at all
      const mode = await this.fetchMode();
      this.ending.signal.throwIfAborted();
      if (mode === null) throw fail('unreachable', 'no answer');
      if (mode === 'readonly') throw fail('read-only', 'Read-only mode');
      throw fail('failed', 'the browser blocked the request');
    }
    this.ending.signal.throwIfAborted();
    if (res.ok) return;

    const detail = await errorText(res);
    this.ending.signal.throwIfAborted();
    if (res.status === 404) throw fail('missing', detail);
    if (res.status !== 403) throw fail('failed', detail);
    throw fail(detail === 'Read-only mode' ? 'read-only' : 'refused', detail);
  }

  private async fetchMode(): Promise<string | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/config`);
      if (!res.ok) return null;
      const data = (await res.json()) as { mode?: string };
      return data.mode ?? 'readwrite';
    } catch {
      return null;
    }
  }

  async fetchConfig(): Promise<ProjectConfig | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/config`);
      if (!res.ok) return null;
      const data = (await res.json()) as { project: ProjectConfig | null };
      return data.project ?? null;
    } catch {
      return null;
    }
  }

  get serverUrl(): string {
    return this.baseUrl;
  }
}

export interface ProjectTargetConfig {
  enabled?: boolean;
  version?: string;
  convention?: string;
  rulesMode?: 'monolith' | 'split';
}

export interface ProjectConfig {
  targets?: (string | Record<string, ProjectTargetConfig | undefined>)[];
  formatting?: {
    tabWidth?: number;
    proseWrap?: string;
    printWidth?: number;
  };
}
