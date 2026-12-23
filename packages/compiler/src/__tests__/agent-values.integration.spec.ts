import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

afterEach(removeTempProjects);

async function compile(field: string): Promise<{ errors: string[]; agent: string }> {
  const root = createTempProject({
    '.promptscript/project.prs': `@meta { id: "a" syntax: "1.2.0" }
@agents {
  helper: {
    description: "d"
    content: "c"
    ${field}
  }
}
`,
  });
  const compiler = createProjectCompiler(root, [{ name: 'codex', config: { version: 'full' } }]);
  const result = await compiler.compile(`${root}/.promptscript/project.prs`);
  return {
    errors: result.errors.map(({ message }) => message),
    agent: result.outputs.get('.codex/agents/helper.toml')?.content ?? '',
  };
}

const textBlock = (value: string): string => `"""\n      ${value}\n    """`;

describe('agent values written as a text block', () => {
  it.each([
    ['sandboxMode', 'read-only', 'sandbox_mode = "read-only"'],
    ['reasoningEffort', 'high', 'model_reasoning_effort = "high"'],
  ])('compiles %s', async (field, value, line) => {
    const { errors, agent } = await compile(`${field}: ${textBlock(value)}`);

    expect(errors).toEqual([]);
    expect(agent).toContain(line);
  });

  it('compiles nickname candidates', async () => {
    const { errors, agent } = await compile(`nicknameCandidates: [${textBlock('Ann')}]`);

    expect(errors).toEqual([]);
    expect(agent).toContain('nickname_candidates = ["Ann"]');
  });

  it.each(['"wrong"', textBlock('wrong'), '{{mode}}'])(
    'does not compile the sandboxMode %s',
    async (value) => {
      const { errors } = await compile(`sandboxMode: ${value}`);

      expect(errors.join()).toContain('sandboxMode');
    }
  );

  it('does not compile a tool list without a name', async () => {
    const { errors } = await compile('tools: ""');

    expect(errors.join()).toContain('tools must name its tools');
  });
});

describe('an empty tool list added by @extend', () => {
  it('does not compile for claude', async () => {
    const root = createTempProject({
      '.promptscript/project.prs': `@meta { id: "a" syntax: "1.2.0" }
@agents {
  helper: {
    description: "d"
    content: "c"
  }
}
@extend agents.helper {
  targets: { claude: { tools: [] } }
}
`,
    });
    const compiler = createProjectCompiler(root, [{ name: 'claude' }]);

    const result = await compiler.compile(`${root}/.promptscript/project.prs`);

    expect(result.errors.map(({ message }) => message).join()).toContain(
      'targets.claude.tools can not be empty'
    );
  });
});

describe('an imported agent with list fields written over several lines', () => {
  it.each([
    ['plain lines', '  Bash\n  Write'],
    ['marked lines', '  - Bash\n  - Write'],
  ])('compiles %s', async (_, lines) => {
    const fields = ['tools', 'disallowedTools', 'skills', 'mcpServers'];
    const root = createTempProject({
      '.promptscript/project.prs': `@meta { id: "a" syntax: "1.2.0" }\n`,
      '.promptscript/agents/helper.md': `---
name: helper
description: d
${fields.map((field) => `${field}: |\n${lines}`).join('\n')}
---

c
`,
    });
    const compiler = createProjectCompiler(root, [{ name: 'claude', config: { version: 'full' } }]);

    const result = await compiler.compile(`${root}/.promptscript/project.prs`);

    expect(result.errors).toEqual([]);
    const agent = result.outputs.get('.claude/agents/helper.md')!.content;
    expect(agent).toContain("tools: ['Bash', 'Write']\n");
    expect(agent).toContain("disallowedTools: ['Bash', 'Write']\n");
    expect(agent).toContain('skills:\n  - Bash\n  - Write\n');
    expect(agent).toContain("mcpServers: ['Bash', 'Write']\n");
  });
});
