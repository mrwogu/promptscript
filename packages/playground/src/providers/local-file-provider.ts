import {
  FileChangeError,
  type ChangeFailure,
  type FileProvider,
  type FileListEntry,
} from './file-provider';
import { serverBaseUrl } from '../utils/server-address';

/** How long a request may take before the server counts as not reachable. */
export const TIMEOUT_MS = 15_000;

/** The answers which have a reason of their own. */
const STATUS_REASONS: Partial<Record<number, ChangeFailure>> = {
  404: 'missing',
  409: 'exists',
  412: 'changed',
};

/** `fetch` and `json` reject with an Error, its name tells that the time was up. */
const isTimeout = (error: unknown): boolean => (error as Error).name === 'TimeoutError';

/**
 * Encode each path segment with encodeURIComponent while preserving `/` separators.
 * This prevents characters like `#`, `?`, and `%` from breaking the URL.
 */
function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

export class LocalFileProvider implements FileProvider {
  private baseUrl: string;
  readonly isReadOnly: boolean;
  private closed = false;
  /** The ETag of the last read of each file. A server without ETags leaves it empty. */
  private readonly tags = new Map<string, string>();
  /** The folder which the server serves, known after `fetchConfig`. */
  workspace?: string;

  constructor(
    readonly host: string,
    readOnly: boolean = false
  ) {
    this.baseUrl = serverBaseUrl(host);
    this.isReadOnly = readOnly;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  close(): void {
    this.closed = true;
  }

  async listFiles(): Promise<FileListEntry[]> {
    const { data } = await this.request('Failed to list files', '/api/files', undefined, true);
    return (data as { files: FileListEntry[] }).files;
  }

  async readFile(path: string): Promise<string> {
    this.tags.delete(path);
    const route = `/api/files/${encodePath(path)}`;
    const { res, data } = await this.request('Failed to read file', route, undefined, true);
    const tag = res.headers.get('ETag');
    if (tag) this.tags.set(path, tag);
    return (data as { content: string }).content;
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
    // A file is only replaced or removed while it is the one which was read
    const tag = method === 'POST' ? undefined : this.tags.get(path);
    const headers = {
      ...(content !== undefined && { 'Content-Type': 'application/json' }),
      ...(tag && { 'If-Match': tag }),
    };
    await this.request(failure, `/api/files/${encodePath(path)}`, {
      method,
      ...(Object.keys(headers).length > 0 && { headers }),
      ...(content !== undefined && { body: JSON.stringify({ content }) }),
    });
  }

  /** Send one request, with its body and its time limit. */
  private async request(
    failure: string,
    route: string,
    init?: RequestInit,
    wantsData = false
  ): Promise<{ res: Response; data: unknown }> {
    const fail = (reason: ChangeFailure, detail: string): FileChangeError =>
      new FileChangeError(`${failure}: ${detail}`, reason, detail);

    let res: Response;
    let data: unknown = null;
    try {
      res = await this.send(route, init);
      if (wantsData || !res.ok) {
        data = await res.json().catch((err: unknown) => {
          // A body which is not JSON leaves the status to speak
          if (isTimeout(err) || (wantsData && res.ok)) throw err;
          return null;
        });
      }
    } catch (err) {
      if (isTimeout(err)) throw fail('unreachable', 'no answer');
      if (err instanceof SyntaxError) throw err;
      // The browser gives no reason, so ask the server whether it is there at all
      const mode = await this.fetchMode();
      if (mode === null) throw fail('unreachable', 'no answer');
      if (mode === 'readonly' && init) throw fail('read-only', 'Read-only mode');
      throw fail('failed', 'the browser blocked the request');
    }
    if (res.ok) return { res, data };

    const detail = (data as { error?: string } | null)?.error ?? res.statusText;
    const reason = STATUS_REASONS[res.status];
    if (reason) throw fail(reason, detail);
    if (res.status !== 403) throw fail('failed', detail);
    throw fail(detail === 'Read-only mode' ? 'read-only' : 'refused', detail);
  }

  private send(route: string, init?: RequestInit): Promise<Response> {
    return fetch(`${this.baseUrl}${route}`, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // prs serve never redirects
      redirect: 'error',
    });
  }

  private async fetchMode(): Promise<string | null> {
    try {
      const res = await this.send('/api/config');
      if (!res.ok) return null;
      const data = (await res.json()) as { mode?: string };
      return data.mode ?? 'readwrite';
    } catch {
      return null;
    }
  }

  async fetchConfig(): Promise<ProjectConfig | null> {
    try {
      const res = await this.send('/api/config');
      if (!res.ok) return null;
      const data = (await res.json()) as { workspace?: string; project: ProjectConfig | null };
      this.workspace = data.workspace;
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
