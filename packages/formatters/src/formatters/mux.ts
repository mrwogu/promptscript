import { createSimpleMarkdownFormatter } from '../create-simple-formatter.js';

export type MuxVersion = 'simple' | 'multifile' | 'full';

export const { Formatter: MuxFormatter, VERSIONS: MUX_VERSIONS } = createSimpleMarkdownFormatter({
  name: 'mux',
  outputPath: 'AGENTS.md',
  description: 'Mux instructions (AGENTS.md)',
  mainFileHeader: '',
  dotDir: '.mux',
  hasSkills: false,
});
