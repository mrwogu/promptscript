import { createSimpleMarkdownFormatter } from '../create-simple-formatter.js';

export type OpenHandsVersion = 'simple' | 'multifile' | 'full';

export const { Formatter: OpenHandsFormatter, VERSIONS: OPENHANDS_VERSIONS } =
  createSimpleMarkdownFormatter({
    name: 'openhands',
    outputPath: 'AGENTS.md',
    description: 'OpenHands instructions (AGENTS.md)',
    mainFileHeader: '',
    dotDir: '.openhands',
    mcpConfigPath: '.openhands/mcp_config.toml',
    mcpConfigFormat: 'toml',
  });
