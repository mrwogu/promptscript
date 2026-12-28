import { createSimpleMarkdownFormatter } from '../create-simple-formatter.js';

export type PochiVersion = 'simple' | 'multifile' | 'full';

export const { Formatter: PochiFormatter, VERSIONS: POCHI_VERSIONS } =
  createSimpleMarkdownFormatter({
    name: 'pochi',
    outputPath: 'AGENTS.md',
    description: 'Pochi instructions (AGENTS.md)',
    mainFileHeader: '',
    dotDir: '.pochi',
  });
