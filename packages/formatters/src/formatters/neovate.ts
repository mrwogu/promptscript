import { createSimpleMarkdownFormatter } from '../create-simple-formatter.js';

export type NeovateVersion = 'simple' | 'multifile' | 'full';

export const { Formatter: NeovateFormatter, VERSIONS: NEOVATE_VERSIONS } =
  createSimpleMarkdownFormatter({
    name: 'neovate',
    outputPath: 'AGENTS.md',
    description: 'Neovate instructions (AGENTS.md)',
    mainFileHeader: '',
    dotDir: '.neovate',
    hasSkills: false,
  });
