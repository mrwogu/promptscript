import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LocalFileProvider } from '../local-file-provider';

function answer(response: Partial<Response>): void {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(response as Response);
}

function answerJson(body: unknown): void {
  answer({ ok: true, headers: new Headers(), json: () => Promise.resolve(body) });
}

describe('LocalFileProvider', () => {
  let provider: LocalFileProvider;

  beforeEach(() => {
    provider = new LocalFileProvider('localhost:3000');
    vi.restoreAllMocks();
  });

  it('constructs with http:// for non-443 ports', () => {
    expect(provider.serverUrl).toBe('http://localhost:3000');
  });

  it('constructs with https:// for port 443', () => {
    const p = new LocalFileProvider('example.com:443');
    expect(p.serverUrl).toBe('https://example.com:443');
  });

  it('isReadOnly defaults to false', () => {
    expect(provider.isReadOnly).toBe(false);
  });

  it('isReadOnly can be set to true', () => {
    const p = new LocalFileProvider('localhost:3000', true);
    expect(p.isReadOnly).toBe(true);
  });

  it('listFiles fetches from /api/files', async () => {
    const mockFiles = { files: [{ path: 'test.prs', size: 10, modified: '2026-01-01' }] };
    answerJson(mockFiles);

    const result = await provider.listFiles();
    expect(fetch).toHaveBeenCalledWith('http://localhost:3000/api/files', expect.anything());
    expect(result).toEqual(mockFiles.files);
  });

  it.each([
    ['fetches from /api/files/*', 'test.prs', 'test.prs'],
    ['preserves path slashes (no encodeURIComponent)', 'src/team.prs', 'src/team.prs'],
    ['encodes # in path segments', 'file#hash.prs', 'file%23hash.prs'],
    ['encodes ? in path segments', 'file?query.prs', 'file%3Fquery.prs'],
    ['encodes % in path segments', '100%done.prs', '100%25done.prs'],
    ['encodes spaces but preserves slashes', 'dir/sub dir/file.prs', 'dir/sub%20dir/file.prs'],
  ])('readFile %s', async (_, path, encoded) => {
    answerJson({ path, content: 'hello' });

    const content = await provider.readFile(path);

    expect(fetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/files/${encoded}`,
      expect.anything()
    );
    expect(content).toBe('hello');
  });

  it.each([
    ['writeFile', 'PUT', 'test.prs', 'test.prs'],
    ['writeFile', 'PUT', 'file#hash.prs', 'file%23hash.prs'],
    ['createFile', 'POST', 'new.prs', 'new.prs'],
    ['createFile', 'POST', 'new?file.prs', 'new%3Ffile.prs'],
  ] as const)('%s sends %s with the text for %s', async (action, method, path, encoded) => {
    answer({ ok: true });

    await provider[action](path, 'updated');

    expect(fetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/files/${encoded}`,
      expect.objectContaining({
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'updated' }),
      })
    );
  });

  it.each([
    ['test.prs', 'test.prs'],
    ['100%done.prs', '100%25done.prs'],
  ])('deleteFile sends DELETE for %s', async (path, encoded) => {
    answer({ ok: true });

    await provider.deleteFile(path);

    expect(fetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/files/${encoded}`,
      expect.objectContaining({ method: 'DELETE' })
    );
  });

  it('throws on failed fetch', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      statusText: 'Not Found',
      json: () => Promise.resolve({}),
    } as Response);

    await expect(provider.readFile('nope.prs')).rejects.toThrow('Not Found');
  });

  it('fetchConfig returns project config from /api/config', async () => {
    answerJson({ project: { targets: ['claude'] } });

    const result = await provider.fetchConfig();
    expect(fetch).toHaveBeenCalledWith('http://localhost:3000/api/config', expect.anything());
    expect(result).toEqual({ targets: ['claude'] });
  });

  it('fetchConfig returns null when project is null', async () => {
    answerJson({ project: null });

    const result = await provider.fetchConfig();
    expect(result).toBeNull();
  });

  it('fetchConfig returns null on fetch error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'));

    const result = await provider.fetchConfig();
    expect(result).toBeNull();
  });

  it('fetchConfig returns null on non-ok response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
    } as Response);

    const result = await provider.fetchConfig();
    expect(result).toBeNull();
  });

  it('does not follow redirects of the server', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: new Headers(),
      json: () => Promise.resolve({ files: [], project: null }),
    } as Response);

    await provider.listFiles();
    await provider.writeFile('a.prs', 'text');
    await provider.fetchConfig();

    expect(request.mock.calls.map(([, init]) => init?.redirect)).toEqual([
      'error',
      'error',
      'error',
    ]);
  });
});
