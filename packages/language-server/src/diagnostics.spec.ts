import { Validator } from '@promptscript/validator';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnose } from './diagnostics.js';

const META = '@meta {\n  id: "a"\n  syntax: "1.4.0"\n}\n';

const codes = (text: string, fileName = 'project.prs'): unknown[] =>
  diagnose(text, fileName).map((diagnostic) => diagnostic.code);

describe('diagnose', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('finds nothing in a good file', () => {
    expect(diagnose(`${META}\n@identity {\n  """\n  Hi\n  """\n}\n`, 'project.prs')).toEqual([]);
  });

  it('gives the code, the place, the severity and the suggestion of a finding', () => {
    expect(diagnose(`${META}\n@identty {\n  a: "b"\n}\n`, 'project.prs')).toEqual([
      {
        code: 'PS019',
        source: 'promptscript',
        severity: 2,
        message: 'Unknown block type @identty.\nDid you mean @identity?',
        range: { start: { line: 5, character: 0 }, end: { line: 5, character: 8 } },
      },
    ]);
  });

  it('shows only the syntax errors of a broken file', () => {
    const found = diagnose('@identty {\n  a: "b"\n}\n@standards {\n', 'project.prs');

    expect(found.map(({ code, severity }) => [code, severity])).toEqual([['PS1000', 1]]);
  });

  it.each(['@', '@meta {\n  id: "', '@use ./', '@extend standards.', '"""', '{{{'])(
    'does not throw on %j',
    (text) => {
      expect(diagnose(text, 'project.prs').length).toBeGreaterThan(0);
    }
  );

  it('asks for @meta only in project.prs', () => {
    const fragment = '@standards {\n  code: ["a"]\n}\n';

    expect(codes(fragment, 'file:///x/.promptscript/project.prs')).toEqual(['PS001']);
    expect(codes(fragment, 'file:///x/.promptscript/standards.prs')).toEqual([]);
  });

  it('leaves id and syntax to the parent of a file which inherits', () => {
    expect(codes('@meta { org: "x" }\n@inherit ./base\n')).toEqual([]);
    expect(codes('@meta { org: "x" }\n')).toEqual(['PS001', 'PS002']);
  });

  it.each([
    ['a required skill', '@skills {\n  a: { content: "x" requires: ["gone"] }\n}\n'],
    ['a required guard', '@guards {\n  a: { content: "x" requires: ["gone"] }\n}\n'],
  ])('does not report %s which another file can have', (_name, block) => {
    expect(codes(META + block)).toEqual([]);
  });

  it('still reports a cycle which the file has alone', () => {
    const block =
      '@skills {\n  a: { content: "x" requires: ["b"] }\n  b: { content: "x" requires: ["a"] }\n}\n';

    expect(codes(META + block)).toContain('PS016');
  });

  it.each([
    ['PS008', '@standards {}\n'],
    ['PS034', '@hooks {\n  a: { timeoutMs: 1000 }\n}\n'],
    ['PS035', '@mcpServers {\n  a: { timeoutMs: 1000 }\n}\n'],
  ])('reports %s only for a file without imports', (code, block) => {
    const meta = '@meta {\n  id: "a"\n  syntax: "1.5.0"\n}\n';

    expect(codes(meta + block)).toContain(code);
    expect(codes(`${meta}@use ./other\n${block}`)).not.toContain(code);
    expect(codes(`${meta}@extend identity {\n  "x"\n}\n${block}`)).not.toContain(code);
  });

  it('treats a @use inside a block as an import', () => {
    expect(
      codes(`${META}@standards {}\n@skills {\n  a: {\n    @use ./phase\n  }\n}\n`)
    ).not.toContain('PS008');
  });

  it('does not run the rules which need the project', () => {
    const block =
      '@skills {\n  a: { description: "d" }\n}\n@identity {\n  """\n  {{name}}\n  """\n}\n';

    expect(codes(META + block)).toEqual([]);
  });

  it('does not miss a composed block which another file can have', () => {
    const block =
      '@prompts {\n  a: {\n    description: "d"\n    system: "s"\n    compose: ["identity"]\n  }\n}\n';
    const meta = '@meta {\n  id: "a"\n  syntax: "1.6.0"\n}\n';

    expect(diagnose(meta + block, 'project.prs').map((found) => found.message)).toEqual([]);
    expect(codes(meta + block.replace('"identity"', '"nope"'))).toEqual(['PS042']);
  });

  it('keeps quiet about a finding which quotes an environment variable', () => {
    const agent = '@agents {\n  a: { description: "d" content: "c" reasoningEffort: "${E}" }\n}\n';

    expect(codes(META + agent)).toEqual([]);
    expect(codes(META + agent.replace('${E}', 'huge'))).toEqual(['PS033']);
  });

  it('reads @commands like the resolver does', () => {
    expect(codes(`${META}@commands {\n  "/a": "x"\n}\n@shortcuts {\n  "/b": "y"\n}\n`)).toEqual([]);
  });

  it('keeps a finding without a suggestion as it is', () => {
    vi.spyOn(Validator.prototype, 'validate').mockReturnValue({
      valid: false,
      errors: [],
      warnings: [],
      infos: [],
      all: [{ ruleId: 'PS999', ruleName: 'x', severity: 'info', message: 'plain' }],
    });

    expect(diagnose(META, 'project.prs')).toEqual([
      expect.objectContaining({ message: 'plain', severity: 3 }),
    ]);
  });
});
