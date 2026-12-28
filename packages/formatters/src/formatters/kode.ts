import { createSimpleMarkdownFormatter } from '../create-simple-formatter.js';

export type KodeVersion = 'simple' | 'multifile' | 'full';

export const { Formatter: KodeFormatter, VERSIONS: KODE_VERSIONS } = createSimpleMarkdownFormatter({
  name: 'kode',
  outputPath: 'AGENTS.md',
  description: 'Kode instructions (AGENTS.md)',
  mainFileHeader: '',
  dotDir: '.kode',
});
