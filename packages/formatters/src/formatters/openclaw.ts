import { createSimpleMarkdownFormatter } from '../create-simple-formatter.js';

export type OpenClawVersion = 'simple' | 'multifile' | 'full';

export const { Formatter: OpenClawFormatter, VERSIONS: OPENCLAW_VERSIONS } =
  createSimpleMarkdownFormatter({
    name: 'openclaw',
    outputPath: 'AGENTS.md',
    description: 'OpenClaw instructions (AGENTS.md)',
    mainFileHeader: '',
    dotDir: '.openclaw',
    skillsDir: '.agents/skills',
  });
