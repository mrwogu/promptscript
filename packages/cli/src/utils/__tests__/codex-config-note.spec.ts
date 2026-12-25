import { describe, it, expect } from 'vitest';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { codexConfigNote } from '../codex-config-note.js';

const PLANNED = 'max_threads = 4\n\n[mcp_servers.s]\ncommand = "a"\n';

describe('codexConfigNote', () => {
  it('should name the keys and tables which compile would not write', () => {
    const existing = `model = "x"\nmax_threads = 8\n\n[mcp_servers.s]\ncommand = "a"\nargs = []\n# note = 1\n\n[mcp_servers.mine]\ncommand = "b"\n`;

    expect(codexConfigNote('/p/.codex/config.toml', existing, PLANNED)).toContain(
      'would not write now: model, max_threads, [mcp_servers.s] args, [mcp_servers.mine].'
    );
  });

  it('should shorten a long list and leave it out when there is none', () => {
    const existing = 'a = 1\nb = 1\nc = 1\nd = 1\ne = 1\nf = 1\ng = 1\n';

    expect(codexConfigNote('/p/.codex/config.toml', existing, PLANNED)).toContain(
      'a, b, c, d, e and 2 more.'
    );
    expect(codexConfigNote('/p/.codex/config.toml', '# mine\n', PLANNED)).not.toContain(
      'would not write now'
    );
  });

  it('should not tell to move settings into the file itself', () => {
    const note = codexConfigNote(join(homedir(), '.codex', 'config.toml'), 'a = 1\n', PLANNED);

    expect(note).toContain('personal Codex config');
    expect(note).not.toContain('~/.codex/config.toml');
  });
});
