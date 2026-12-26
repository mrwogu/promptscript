import { describe, it, expect } from 'vitest';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { codexConfigNote } from '../codex-config-note.js';

const PLANNED = 'max_threads = 4\n\n[mcp_servers.s]\ncommand = "a"\n';
const note = (existing: string): string =>
  codexConfigNote('/p/.codex/config.toml', existing, PLANNED);

describe('codexConfigNote', () => {
  it('should name the key paths which compile would not write', () => {
    const existing = `model = "x"\nmax_threads = 8\n\n[mcp_servers.s]\ncommand = "a"\nargs = []\n# note = 1\n\n[mcp_servers.mine]\ncommand = "b"\n`;

    expect(note(existing)).toContain(
      'would not write now: model, max_threads, mcp_servers.s.args, mcp_servers.mine.'
    );
  });

  it('should shorten a long list and leave it out when there is none', () => {
    const existing = 'a = 1\nb = 1\nc = 1\nd = 1\ne = 1\nf = 1\ng = 1\n';

    expect(note(existing)).toContain('a, b, c, d, e and 2 more.');
    expect(note('# mine\n')).not.toContain('would not write now');
  });

  it.each([
    ['a wrapped list', 'args = [\n  "--token",\n  "SECRET==",\n]\n'],
    ['a nested list', 'args = [\n  ["SECRET=1"],\n]\n'],
    ['a multi-line string', 'text = """\nSECRET=1\n[SECRET]\n"""\n'],
    ['a URL value', 'url = "https://example.com/?token=SECRET"\n'],
    ['a comment behind a header', '[t] # ]SECRET]\n'],
    ['an inline table', 'env = { TOKEN = "SECRET=" }\n'],
    ['a quoted key', '"https://example.com/?token=SECRET" = 1\n'],
    ['a quoted table name', '[mcp_servers."https://SECRET@example.com"]\ncommand = "a"\n'],
    ['a key in a table', '[mcp_servers.s.http_headers]\n"Bearer SECRET" = "x"\n'],
  ])('should not print a secret of %s', (_, existing) => {
    const text = note(existing);

    expect(text).toContain('would not write now: ');
    expect(text).not.toContain('SECRET');
  });

  it('should name no line of a file which is too deep to compare', () => {
    const text = note(`${Array<string>(20000).fill('a').join('.')} = 1\n`);

    expect(text).toContain('written or edited by hand');
  });

  it('should say where a file is not TOML, without its text', () => {
    const text = note('a = 1\ntoken = SECRET\n[broken\n');

    expect(text).toMatch(/config\.toml is not valid TOML, see line 2, column \d+\. Move/);
    expect(text).not.toContain('edited by hand');
    expect(text).not.toContain('SECRET');
  });

  it('should read a file with a byte order mark', () => {
    expect(note('\uFEFFmodel = "x"\n')).toContain('would not write now: model.');
  });

  it('should not tell to move settings into the file itself', () => {
    const note = codexConfigNote(join(homedir(), '.codex', 'config.toml'), 'a = 1\n', PLANNED);

    expect(note).toContain('personal Codex config');
    expect(note).not.toContain('~/.codex/config.toml');
  });
});
