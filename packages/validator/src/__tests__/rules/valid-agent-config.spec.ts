import { describe, it, expect } from 'vitest';
import { validAgentConfig } from '../../rules/valid-agent-config.js';
import type { RuleContext, ValidationMessage } from '../../types.js';
import type { Program, SourceLocation, Block, ObjectContent, Value } from '@promptscript/core';

const loc: SourceLocation = { file: 'test.prs', line: 1, column: 1, offset: 0 };

function makeAgentsBlock(agents: Record<string, Record<string, Value>>): Block {
  return {
    type: 'Block',
    name: 'agents',
    content: {
      type: 'ObjectContent',
      properties: agents,
      loc,
    } as ObjectContent,
    loc,
  };
}

function makeAst(agents: Record<string, Record<string, Value>>): Program {
  return {
    type: 'Program',
    blocks: [makeAgentsBlock(agents)],
    uses: [],
    extends: [],
    loc,
  };
}

function validate(agents: Record<string, Record<string, Value>>): ValidationMessage[] {
  const ast = makeAst(agents);
  const messages: ValidationMessage[] = [];
  const ctx: RuleContext = {
    ast,
    config: { strict: false } as unknown as RuleContext['config'],
    report: (msg) => {
      messages.push({
        ...msg,
        ruleId: 'PS033',
        ruleName: 'valid-agent-config',
        severity: msg.severity ?? 'warning',
        location: msg.location ?? loc,
      } as ValidationMessage);
    },
  };
  validAgentConfig.validate(ctx);
  return messages;
}

describe('PS033: valid-agent-config', () => {
  it('should accept valid agent with all fields', () => {
    const messages = validate({
      reviewer: {
        description: 'Review changed code',
        content: 'Review correctness and security.',
        reasoningEffort: 'high',
        sandboxMode: 'read-only',
        nicknameCandidates: ['reviewer', 'auditor'],
      },
    });
    expect(messages).toHaveLength(0);
  });

  it('should accept per-target overrides', () => {
    const messages = validate({
      reviewer: {
        description: 'Review',
        tools: ['Read', 'Execute'],
        targets: { claude: { tools: ['Read', 'Bash'], model: 'sonnet' } },
      },
    });
    expect(messages).toHaveLength(0);
  });

  it('should reject targets that is not an object', () => {
    const messages = validate({ reviewer: { description: 'Review', targets: ['claude'] } });
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('targets must be an object');
    expect(messages[0]!.severity).toBe('error');
  });

  it('should reject a target override that is not an object', () => {
    const messages = validate({ reviewer: { description: 'Review', targets: { claude: 'x' } } });
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('targets.claude must be an object');
  });

  it('should reject nested targets in an override', () => {
    const messages = validate({
      reviewer: { description: 'Review', targets: { claude: { targets: {} } } },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('can not contain targets');
  });

  it('should warn about an unknown target in targets', () => {
    const messages = validate({
      reviewer: { description: 'Review', targets: { claud: { model: 'opus' } } },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('unknown target "claud"');
    expect(messages[0]!.severity).toBe('warning');
  });

  it('should accept agent with only description', () => {
    const messages = validate({
      simple: { description: 'Simple agent' },
    });
    expect(messages).toHaveLength(0);
  });

  it('should reject non-string reasoningEffort', () => {
    const messages = validate({
      bad: { reasoningEffort: 123 },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('reasoningEffort must be a string');
  });

  it('should reject invalid reasoningEffort value', () => {
    const messages = validate({
      bad: { reasoningEffort: 'ultra' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('invalid reasoningEffort');
  });

  it('should accept all valid reasoningEffort values', () => {
    for (const effort of ['low', 'medium', 'high']) {
      const messages = validate({ test: { reasoningEffort: effort } });
      expect(messages).toHaveLength(0);
    }
  });

  it('should reject non-string sandboxMode', () => {
    const messages = validate({
      bad: { sandboxMode: true },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('sandboxMode must be a string');
  });

  it('should reject invalid sandboxMode value', () => {
    const messages = validate({
      bad: { sandboxMode: 'unrestricted' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('invalid sandboxMode');
  });

  it('should accept all valid sandboxMode values', () => {
    for (const mode of ['read-only', 'workspace-write', 'danger-full-access']) {
      const messages = validate({ test: { sandboxMode: mode } });
      expect(messages).toHaveLength(0);
    }
  });

  it('should reject non-array nicknameCandidates', () => {
    const messages = validate({
      bad: { nicknameCandidates: 'reviewer' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('must be an array');
  });

  it('should reject empty nicknameCandidates', () => {
    const messages = validate({
      bad: { nicknameCandidates: [] },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('must not be empty');
  });

  it('should reject non-string in nicknameCandidates', () => {
    const messages = validate({
      bad: { nicknameCandidates: ['valid', 123] },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('must contain only strings');
  });

  it('should reject duplicate nicknameCandidates', () => {
    const messages = validate({
      bad: { nicknameCandidates: ['dup', 'dup'] },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('duplicate');
  });

  it('should reject modelReasoningEffort', () => {
    const messages = validate({
      bad: { modelReasoningEffort: 'high' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('modelReasoningEffort');
  });

  it('should reject developerInstructions', () => {
    const messages = validate({
      bad: { developerInstructions: 'some text' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('developerInstructions');
  });

  it('should reject generic mode', () => {
    const messages = validate({
      bad: { mode: 'autonomous' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('generic agent mode');
  });

  it('should skip non-object agent value', () => {
    const messages = validate({
      bad: 'not-an-object' as unknown as Record<string, Value>,
    });
    expect(messages).toHaveLength(0);
  });

  it('should return empty for non-ObjectContent block', () => {
    const ast: Program = {
      type: 'Program',
      blocks: [
        {
          type: 'Block',
          name: 'agents',
          content: { type: 'TextContent', value: 'text', loc },
          loc,
        },
      ],
      uses: [],
      extends: [],
      loc,
    };
    const messages: ValidationMessage[] = [];
    const ctx: RuleContext = {
      ast,
      config: { strict: false } as unknown as RuleContext['config'],
      report: (msg) =>
        messages.push({
          ...msg,
          ruleId: 'PS033',
          ruleName: 'valid-agent-config',
          severity: msg.severity ?? 'warning',
          location: msg.location ?? loc,
        } as ValidationMessage),
    };
    validAgentConfig.validate(ctx);
    expect(messages).toHaveLength(0);
  });

  it('should return empty when no agents block', () => {
    const ast: Program = {
      type: 'Program',
      blocks: [],
      uses: [],
      extends: [],
      loc,
    };
    const messages: ValidationMessage[] = [];
    const ctx: RuleContext = {
      ast,
      config: { strict: false } as unknown as RuleContext['config'],
      report: (msg) =>
        messages.push({
          ...msg,
          ruleId: 'PS033',
          ruleName: 'valid-agent-config',
          severity: msg.severity ?? 'warning',
          location: msg.location ?? loc,
        } as ValidationMessage),
    };
    validAgentConfig.validate(ctx);
    expect(messages).toHaveLength(0);
  });
});

describe('PS033: values written as a text block or a parameter', () => {
  const block = (value: string): Value => ({ type: 'TextContent', value, loc });
  const unbound: Value = { type: 'TemplateExpression', name: 'x', loc };
  const messagesFor = (fields: Record<string, Value>): string[] =>
    validate({ reviewer: fields }).map(({ message }) => message);

  it('accepts valid values written as a text block', () => {
    expect(
      messagesFor({
        reasoningEffort: block('high'),
        sandboxMode: block('read-only'),
        nicknameCandidates: [block('ann')],
        tools: block('Read\nEdit'),
        disallowedTools: ['Write', block('Bash')],
      })
    ).toEqual([]);
  });

  it.each<[string, Value]>([
    ['reasoningEffort', block('huge')],
    ['reasoningEffort', unbound],
    ['sandboxMode', block('everything')],
    ['sandboxMode', unbound],
    ['nicknameCandidates', [unbound]],
    ['nicknameCandidates', ['ann', block('ann')]],
  ])('rejects an invalid %s', (field, value) => {
    expect(messagesFor({ [field]: value })).toHaveLength(1);
  });

  it.each<[string, Value]>([
    ['an empty string', ''],
    ['an empty text block', block(' ')],
    ['only separators', ' , '],
    ['a number', 5],
    ['an object', { Read: true }],
    ['a parameter that is not bound', unbound],
    ['a list with such a parameter', ['Read', unbound]],
    ['a list with an empty name', ['']],
    ['a list with a number', [1]],
  ])('rejects a tool list that is %s', (_name, value) => {
    for (const field of ['tools', 'disallowedTools']) {
      expect(messagesFor({ [field]: value })).toEqual([
        `Agent "reviewer": ${field} must name its tools`,
      ]);
    }
  });

  it('checks the tool lists of a target override', () => {
    expect(messagesFor({ targets: { claude: { tools: '' } } })).toEqual([
      'Agent "reviewer": targets.claude.tools must name its tools',
    ]);
  });
});

describe('PS033: empty tool lists', () => {
  const messagesFor = (fields: Record<string, Value>): string[] =>
    validate({ reviewer: fields }).map(({ message }) => message);

  it('accepts a shared and a github list, and an empty deny list', () => {
    const fields: Record<string, Value> = {
      tools: [],
      disallowedTools: [],
      targets: { github: { tools: [] }, claude: { disallowedTools: [] } },
    };

    expect(messagesFor(fields)).toEqual([]);
  });

  it.each(['claude', 'grok', 'factory'])('rejects an empty list for %s', (target) => {
    expect(messagesFor({ targets: { [target]: { tools: [] } } })).toEqual([
      `Agent "reviewer": targets.${target}.tools can not be empty, ${target} would give the agent every tool`,
    ]);
  });
});

describe('PS033: reasoningEffort of an override', () => {
  const messagesFor = (target: string, reasoningEffort: string): string[] =>
    validate({ reviewer: { targets: { [target]: { reasoningEffort } } } }).map(
      ({ message }) => message
    );

  it.each(['ultra', 'max', 'xhigh', 'high', 'medium', 'low', 'minimal', 'none'])(
    'accepts the codex level %s',
    (level) => {
      expect(messagesFor('codex', level)).toEqual([]);
    }
  );

  it.each(['codex', 'factory'])('rejects an unknown level for %s', (target) => {
    expect(messagesFor(target, 'huge')).toHaveLength(1);
  });

  it('keeps the factory levels', () => {
    expect(messagesFor('factory', 'xhigh')).toHaveLength(1);
  });

  it('does not check a target that does not write the field', () => {
    expect(messagesFor('claude', 'xhigh')).toEqual([]);
  });
});

describe('PS033: small values', () => {
  const messagesFor = (fields: Record<string, Value>): string[] =>
    validate({ reviewer: fields }).map(({ message }) => message);

  it.each<[string, Record<string, Value>, string]>([
    [
      'an override sandboxMode',
      { targets: { codex: { sandboxMode: 'bad' } } },
      'invalid targets.codex.sandboxMode "bad"',
    ],
    [
      'an override reasoningEffort',
      { targets: { factory: { reasoningEffort: 1 } } },
      'targets.factory.reasoningEffort must be a string',
    ],
    [
      'an empty nickname',
      { nicknameCandidates: [''] },
      'nicknameCandidates can not hold an empty name',
    ],
    [
      'a blank nickname',
      { nicknameCandidates: [' \t'] },
      'nicknameCandidates can not hold an empty name',
    ],
    [
      'two tools in one item',
      { tools: ['Read\nWrite'] },
      String.raw`tools item "Read\nWrite" must name one tool`,
    ],
  ])('rejects %s', (_, fields, message) => {
    expect(messagesFor(fields)).toEqual([`Agent "reviewer": ${message}`]);
  });

  it('accepts a pattern over two lines in one item', () => {
    expect(messagesFor({ tools: ['Bash(a:*,\n b:*)'] })).toEqual([]);
  });
});

describe('PS033: a value which is no plain word', () => {
  const VALUE = 'q7w8e9r0t1y2';

  it.each([
    ['reasoningEffort', { reasoningEffort: VALUE }, 'invalid reasoningEffort'],
    ['sandboxMode', { sandboxMode: VALUE }, 'invalid sandboxMode'],
    [
      'a field of a target',
      { targets: { codex: { reasoningEffort: VALUE } } },
      'invalid targets.codex.reasoningEffort',
    ],
    ['a nickname', { nicknameCandidates: [VALUE, VALUE] }, 'duplicate nicknameCandidate'],
  ])('is not in the message for %s', (_, fields, message) => {
    expect(validate({ reviewer: fields }).map((found) => found.message)).toEqual([
      `Agent "reviewer": ${message}`,
    ]);
  });

  it('leaves a plain word in the message', () => {
    const [found] = validate({ reviewer: { sandboxMode: 'unrestricted' } });

    expect(found?.message).toBe('Agent "reviewer": invalid sandboxMode "unrestricted"');
  });
});

describe('PS033: list items that do not name one tool', () => {
  it.each(['\n,\n', '{{x}}\n-', 'Read, Write', '-', ','])('rejects %j', (item) => {
    expect(validate({ reviewer: { tools: [item] } })).toHaveLength(1);
  });
});

describe('PS033: the message for an item with several names', () => {
  const messagesFor = (item: string): string[] =>
    validate({ reviewer: { disallowedTools: ['Read', item] } }).map(({ message }) => message);

  it('names the item', () => {
    expect(messagesFor('Read, Write')).toEqual([
      'Agent "reviewer": disallowedTools item "Read, Write" must name one tool',
    ]);
  });

  it.each([
    `Read, ${'x'.repeat(100)}`,
    `Read,${' '.repeat(100)}Write`,
    'Read, q7w8e9r0t1y2',
    'Read, Write, Grep, Glob',
  ])('gives the position of %s', (item) => {
    expect(messagesFor(item)).toEqual([
      'Agent "reviewer": disallowedTools item 2 must name one tool',
    ]);
  });

  it('accepts a parenthesis inside quotes', () => {
    expect(messagesFor("Bash(echo ':)', x)")).toEqual([]);
  });
});

describe('PS033: a target override with a field called type', () => {
  it.each(['reviewer', 'TextContent'])('checks its fields: %s', (type) => {
    const messages = validate({ a: { targets: { claude: { type, tools: ['Read, Write'] } } } });

    expect(messages.map(({ message }) => message)).toEqual([
      expect.stringContaining('item "Read, Write" must name one tool'),
    ]);
  });
});
