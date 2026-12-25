import { join } from 'node:path';
import { parse as parseToml } from 'smol-toml';
import { parse as parseYaml } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const HEADERS = {
  Authorization: 'Bearer ${API_TOKEN}',
  'X-Key': '$COPILOT_MCP_KEY',
  'X-Secret': '${{ secrets.COPILOT_MCP_KEY }}',
};

afterEach(removeTempProjects);

async function compile(name: string): Promise<(path: string) => string> {
  const headers = Object.entries(HEADERS)
    .map(([key, value]) => `"${key}": "${value}"`)
    .join(' ');
  const root = createTempProject({
    'project.prs': [
      '@meta { id: "p" syntax: "1.6.0" }',
      '@identity { """Dev.""" }',
      `@mcpServers { api: { transport: "http" url: "https://example.com/mcp" headers: { ${headers} } } }`,
      '@agents { a: { description: "A" content: "Work." mcpServers: ["api"] } }',
    ].join('\n'),
  });
  const compiler = createProjectCompiler(root, [{ name, config: { version: 'full' } }]);
  const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));
  expect(errors).toEqual([]);
  return (path) => outputs.get(path)?.content ?? '';
}

describe('headers of an MCP server of an agent', () => {
  it('should stay as written in a github agent', async () => {
    const read = await compile('github');

    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(read('.github/agents/a.md'))?.[1] ?? '';

    expect(parseYaml(frontmatter)).toMatchObject({
      'mcp-servers': { api: { type: 'http', headers: HEADERS } },
    });
  });

  it('should stay as written in a codex agent', async () => {
    const read = await compile('codex');

    expect(parseToml(read('.codex/agents/a.toml'))).toMatchObject({
      mcp_servers: {
        api: {
          bearer_token_env_var: 'API_TOKEN',
          http_headers: {
            'X-Key': HEADERS['X-Key'],
            'X-Secret': HEADERS['X-Secret'],
          },
        },
      },
    });
  });
});
