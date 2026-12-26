import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LocalFileProvider } from '../local-file-provider';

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
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockFiles),
    } as Response);

    const result = await provider.listFiles();
    expect(fetch).toHaveBeenCalledWith('http://localhost:3000/api/files', expect.anything());
    expect(result).toEqual(mockFiles.files);
  });

  it('readFile fetches from /api/files/*', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ path: 'test.prs', content: 'hello' }),
    } as Response);

    const content = await provider.readFile('test.prs');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/test.prs',
      expect.anything()
    );
    expect(content).toBe('hello');
  });

  it('readFile preserves path slashes (no encodeURIComponent)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ path: 'src/team.prs', content: 'hello' }),
    } as Response);

    await provider.readFile('src/team.prs');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/src/team.prs',
      expect.anything()
    );
  });

  it('readFile encodes # in path segments', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ path: 'file#hash.prs', content: 'hello' }),
    } as Response);

    await provider.readFile('file#hash.prs');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/file%23hash.prs',
      expect.anything()
    );
  });

  it('readFile encodes ? in path segments', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ path: 'file?query.prs', content: 'hello' }),
    } as Response);

    await provider.readFile('file?query.prs');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/file%3Fquery.prs',
      expect.anything()
    );
  });

  it('readFile encodes % in path segments', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ path: '100%done.prs', content: 'hello' }),
    } as Response);

    await provider.readFile('100%done.prs');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/100%25done.prs',
      expect.anything()
    );
  });

  it('readFile encodes spaces but preserves slashes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ path: 'dir/sub dir/file.prs', content: 'hello' }),
    } as Response);

    await provider.readFile('dir/sub dir/file.prs');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/dir/sub%20dir/file.prs',
      expect.anything()
    );
  });

  it('writeFile encodes special characters in path', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

    await provider.writeFile('file#hash.prs', 'updated');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/file%23hash.prs',
      expect.objectContaining({
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'updated' }),
      })
    );
  });

  it('createFile encodes special characters in path', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

    await provider.createFile('new?file.prs', 'content');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/new%3Ffile.prs',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'content' }),
      })
    );
  });

  it('deleteFile encodes special characters in path', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

    await provider.deleteFile('100%done.prs');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/100%25done.prs',
      expect.objectContaining({
        method: 'DELETE',
      })
    );
  });

  it('writeFile sends PUT to /api/files/*', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

    await provider.writeFile('test.prs', 'updated');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/test.prs',
      expect.objectContaining({
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'updated' }),
      })
    );
  });

  it('createFile sends POST to /api/files/*', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

    await provider.createFile('new.prs', 'content');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/new.prs',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'content' }),
      })
    );
  });

  it('deleteFile sends DELETE to /api/files/*', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);

    await provider.deleteFile('test.prs');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/files/test.prs',
      expect.objectContaining({
        method: 'DELETE',
      })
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
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ project: { targets: ['claude'] } }),
    } as Response);

    const result = await provider.fetchConfig();
    expect(fetch).toHaveBeenCalledWith('http://localhost:3000/api/config', expect.anything());
    expect(result).toEqual({ targets: ['claude'] });
  });

  it('fetchConfig returns null when project is null', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ project: null }),
    } as Response);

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
});
