import { createOutputPlan, noopLogger } from '@promptscript/core';
import type { CompileResult, FormatterOutput } from '@promptscript/compiler';
import {
  applyConfiguredHeader,
  finalizeOutputPlan,
  withoutInjectedHeader,
  withoutInsertedMarker,
} from '../output-plan.js';

vi.mock('../../prettier/post-format.js', () => ({
  postFormatWithPrettier: vi.fn(async (outputs: Map<string, FormatterOutput>) => {
    for (const output of outputs.values()) {
      output.content = `formatted\n${output.content}`;
    }
  }),
}));

function createResult(): CompileResult {
  const output: FormatterOutput = {
    path: '.github/instructions.md',
    content: '<!-- PromptScript generated -->\nraw',
  };
  const outputPlan = createOutputPlan([{ owner: 'github', output }]);
  return {
    success: true,
    outputs: new Map([[output.path, { ...output }]]),
    outputPlan,
    errors: [],
    warnings: [],
    stats: {
      resolveTime: 0,
      validateTime: 0,
      formatTime: 0,
      totalTime: 0,
    },
  };
}

describe('finalizeOutputPlan', () => {
  it('derives identical plans for compile, dry-run, and diff consumers', async () => {
    const results = await Promise.all(
      ['compile', 'dry-run', 'diff'].map(async () =>
        finalizeOutputPlan(createResult(), {
          header: '# Header',
          projectRoot: '/project',
          logger: noopLogger,
        })
      )
    );

    const signatures = results.map(({ outputs, outputPlan }) => ({
      paths: outputPlan?.files.map((file) => file.path),
      contents: outputPlan?.files.map((file) => file.content),
      outputPaths: [...outputs.keys()],
    }));

    expect(signatures[0]).toEqual(signatures[1]);
    expect(signatures[1]).toEqual(signatures[2]);
  });

  it('skips the Prettier post-format when postFormat is false', async () => {
    const finalized = await finalizeOutputPlan(createResult(), {
      projectRoot: '/project',
      logger: noopLogger,
      postFormat: false,
    });

    expect(finalized.outputs.get('.github/instructions.md')?.content).toBe(
      '<!-- PromptScript generated -->\nraw'
    );
    expect(finalized.warnings).toEqual([]);
  });

  it('excludes output added after the compiler plan unless explicitly approved', async () => {
    const result = createResult();
    result.outputs.set('unplanned.md', {
      path: 'unplanned.md',
      content: 'must not be written',
    });

    const finalized = await finalizeOutputPlan(result, {
      projectRoot: '/project',
      logger: noopLogger,
    });

    expect(finalized.outputPlan?.files.map((file) => file.path)).toEqual([
      '.github/instructions.md',
    ]);
    expect(finalized.outputs.has('unplanned.md')).toBe(false);
  });

  it('includes an explicitly approved migration output in the final plan', async () => {
    const result = createResult();
    result.outputs.set('.factory/hooks.json', {
      path: '.factory/hooks.json',
      content: '{}',
    });

    const finalized = await finalizeOutputPlan(result, {
      projectRoot: '/project',
      logger: noopLogger,
      additionalOutputPaths: ['.factory/hooks.json'],
    });

    expect(finalized.outputPlan?.files.map((file) => file.path)).toEqual([
      '.factory/hooks.json',
      '.github/instructions.md',
    ]);
  });

  it('applies headers and plans nested additional files', async () => {
    const child: FormatterOutput = {
      path: '.github/prompts/child.md',
      content: '<!-- PromptScript generated -->\nchild content',
    };
    const output: FormatterOutput = {
      path: '.github/instructions.md',
      content: '<!-- PromptScript generated -->\nroot content',
      additionalFiles: [child],
    };
    const result = createResult();
    result.outputs = new Map([[output.path, output]]);
    result.outputPlan = createOutputPlan([{ owner: 'github', output }]);

    const finalized = await finalizeOutputPlan(result, {
      header: '# Header',
      projectRoot: '/project',
      logger: noopLogger,
    });

    expect(finalized.outputPlan.files).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: child.path,
          content: '<!-- PromptScript generated -->\n\n# Header\nchild content',
        }),
      ])
    );
    expect(finalized.outputs.get(child.path)?.content).toBe(
      '<!-- PromptScript generated -->\n\n# Header\nchild content'
    );
  });

  it('should keep the retired files which cleanup needs', async () => {
    const output: FormatterOutput = {
      path: 'AGENTS.md',
      content: '# A\n',
      retiredOutputFiles: [{ path: '.codex/mcp.json', content: '{}\n' }],
    };
    const outputs = new Map([[output.path, output]]);
    const outputPlan = createOutputPlan([{ output, owner: 'codex' }]);

    const finalized = await finalizeOutputPlan(
      { outputs, outputPlan },
      { projectRoot: '/tmp', logger: noopLogger, postFormat: false }
    );

    expect(finalized.outputs.get('AGENTS.md')?.retiredOutputFiles).toEqual(
      output.retiredOutputFiles
    );
  });
});

describe('applyConfiguredHeader for prompt files', () => {
  const marker =
    '<!-- PromptScript 2026-01-01T00:00:00.000Z | source: p.prs | target: x - do not edit -->';

  it('leaves a prompt target output without the header', () => {
    const preview: FormatterOutput = {
      path: 'prompts/reply.md',
      content: `${marker}\n\nSystem text`,
      target: 'prompt-text',
    };
    const coding: FormatterOutput = {
      path: 'CLAUDE.md',
      content: `${marker}\n\nText`,
      target: 'claude',
    };
    const outputs = new Map([preview, coding].map((output) => [output.path, output]));

    applyConfiguredHeader(outputs, '# Header');

    expect(preview.content).not.toContain('# Header');
    expect(coding.content).toContain('# Header');
  });

  it('leaves a bundle file without the header even when it quotes a marker', () => {
    const bundle: FormatterOutput = {
      path: 'prompts/reply.json',
      content: `{\n  "$schema": "https://getpromptscript.dev/schema/prompt-bundle/v1.json",\n  "description": "# promptscript-generated: in a message"\n}\n`,
    };

    applyConfiguredHeader(new Map([[bundle.path, bundle]]), '# Header');

    expect(JSON.parse(bundle.content)).toHaveProperty('description');
    expect(bundle.content).not.toContain('# Header');
  });
});

describe('withoutInjectedHeader', () => {
  const repair = (content: string): string =>
    withoutInjectedHeader('.claude/settings.json', content, 'Do not edit.');

  it('should leave invalid JSON without a marker as it is', () => {
    const content = '{\n\nDo not edit.\n}';

    expect(repair(content)).toBe(content);
  });

  it('should leave a file which stays invalid without the header as it is', () => {
    const content = '{ "a": "# promptscript-generated:a",\n\nDo not edit.\n';

    expect(repair(content)).toBe(content);
  });
});

describe('withoutInsertedMarker', () => {
  const stamp = 'static | source: a.prs | target: cursor';
  const html = `<!-- PromptScript ${stamp} - do not edit -->`;
  const withHeader = (content: string): string => {
    const output: FormatterOutput = { path: '.cursorrules', content };
    applyConfiguredHeader(new Map([[output.path, output]]), 'One\n\nTwo');
    return output.content;
  };

  it.each([
    ['at the top', `${html}\n\nOne\n\nTwo\n\nBody\n`, 'One\n\nTwo\n\nBody\n'],
    ['below a title', `# Title\n\n${html}\n\nBody\n`, '# Title\n\nBody\n'],
    [
      'in frontmatter',
      `---\n# promptscript-generated: ${stamp}\na: 1\n---\n\nBody\n`,
      '---\na: 1\n---\n\nBody\n',
    ],
  ])('should give back the content for a marker %s', (_name, marked, original) => {
    expect(withoutInsertedMarker(marked, undefined)).toBe(original);
    expect(withoutInsertedMarker(withHeader(marked), 'One\n\nTwo\n')).toBe(original);
  });

  it('should leave a marker which the text only mentions', () => {
    const rest = 'Text\n\n<!-- PromptScript example -->\n';

    expect(withoutInsertedMarker(`${html}\n\n${rest}`, undefined)).toBe(rest);
  });

  it.each([
    ['a marker further down', `Intro\n\n${html}\n\nBody\n`],
    ['no marker', 'One\n\nTwo\n\nBody\n'],
  ])('should find nothing to take out for %s', (_name, content) => {
    expect(withoutInsertedMarker(content, 'One\n\nTwo')).toBeUndefined();
  });
});
