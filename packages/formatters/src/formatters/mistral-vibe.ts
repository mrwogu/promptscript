import { createSimpleMarkdownFormatter } from '../create-simple-formatter.js';

export type MistralVibeVersion = 'simple' | 'multifile' | 'full';

export const { Formatter: MistralVibeFormatter, VERSIONS: MISTRAL_VIBE_VERSIONS } =
  createSimpleMarkdownFormatter({
    name: 'mistral-vibe',
    outputPath: 'AGENTS.md',
    description: 'Mistral Vibe instructions (AGENTS.md)',
    mainFileHeader: '',
    dotDir: '.vibe',
  });
