import { describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Compiler } from '@promptscript/compiler';
import { FormatterRegistry } from '@promptscript/formatters';
import { scopedRuleWarning, withRuleVersions, writesScopedRules } from '../scoped-rules.js';

const RULES = [{ name: 'react', file: '/repo/.cursor/rules/react.mdc' }];

describe('withRuleVersions', () => {
  it('asks only Cursor for the version that writes scoped rules', () => {
    expect(withRuleVersions(['claude', 'cursor', 'grok'])).toEqual([
      'claude',
      { cursor: { version: 'multifile' } },
      'grok',
    ]);
  });
});

describe('scopedRuleWarning', () => {
  it('says nothing without scoped rules', () => {
    expect(scopedRuleWarning([], '/repo')).toEqual([]);
  });

  it('names each rule with its file', () => {
    expect(scopedRuleWarning(RULES, '/repo')).toEqual([
      'Scoped rules (@guards) were imported: "react" (.cursor/rules/react.mdc). Targets without ' +
        'path-specific rules do not write them, so do not delete the source files.',
    ]);
  });

  it('lists the configured targets that do not write them', () => {
    const [warning] = scopedRuleWarning(RULES, '/repo', [
      { name: 'claude' },
      { name: 'cursor' },
      { name: 'opencode' },
      { name: 'my-own-target' },
    ]);

    expect(warning).toContain(
      'Configured targets that do not write them: cursor, opencode, my-own-target.'
    );
    expect(warning).toContain('cursor writes them with version: multifile.');
  });

  it('lists Grok only with the version simple', () => {
    const [byDefault] = scopedRuleWarning(RULES, '/repo', [{ name: 'grok' }]);
    const [simple] = scopedRuleWarning(RULES, '/repo', [
      { name: 'grok', config: { version: 'simple' } },
    ]);

    expect(byDefault).not.toContain('Configured targets');
    expect(simple).toContain('Configured targets that do not write them: grok.');
  });

  it('lists no target when all of them write the rules', () => {
    const [warning] = scopedRuleWarning(RULES, '/repo', [
      { name: 'claude' },
      { name: 'cursor', config: { version: 'multifile' } },
    ]);

    expect(warning).not.toContain('Configured targets');
  });
});

describe('writesScopedRules', () => {
  it('matches what each target compiles', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prs-scoped-rules-'));
    await writeFile(
      join(dir, 'project.prs'),
      '@meta { id: "x" syntax: "1.6.0" }\n@identity {\n  """\n  You are a dev.\n  """\n}\n' +
        '@guards {\n  "react": {\n    applyTo: ["src/**"]\n    description: "R"\n' +
        '    content: """\n    - MARKER rule.\n    """\n  }\n}\n'
    );

    const targets = FormatterRegistry.listDefault().flatMap((name) => {
      const versions = Object.keys(
        (
          FormatterRegistry.get(name)!.constructor as { getSupportedVersions?: () => object }
        ).getSupportedVersions?.() ?? {}
      );
      return [undefined, ...versions].map((version) => ({ name, version }));
    });
    for (const { name, version } of targets) {
      const config = version === undefined ? undefined : { version };
      const result = await new Compiler({
        resolver: { registryPath: join(dir, 'registry'), localPath: dir },
        formatters: [config ? { name, config } : name],
      }).compile(join(dir, 'project.prs'));

      const output = [...result.outputs.values()].map((file) => file.content).join('\n');
      expect(writesScopedRules({ name, config }), `${name} ${version}`).toBe(
        output.includes('MARKER rule')
      );
    }
    await rm(dir, { recursive: true, force: true });
  }, 120_000);
});
