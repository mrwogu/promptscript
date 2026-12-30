import { createSimpleMarkdownFormatter } from '../create-simple-formatter.js';

export type PiVersion = 'simple' | 'multifile' | 'full';

export const { Formatter: PiFormatter, VERSIONS: PI_VERSIONS } = createSimpleMarkdownFormatter({
  name: 'pi',
  outputPath: 'AGENTS.md',
  description: 'Pi instructions (AGENTS.md)',
  mainFileHeader: '',
  dotDir: '.pi',
});
