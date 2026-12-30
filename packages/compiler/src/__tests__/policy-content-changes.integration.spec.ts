import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PolicyDefinition } from '@promptscript/core';
import { Compiler } from '../compiler.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const META = '@meta { id: "x" syntax: "1.7.0" }\n';
const review = (content: string): string =>
  `${META}@skills {\n  review: { description: "d" content: "${content}" }\n}\n`;
const PHASE = `${META}@skills {\n  one: { description: "one" content: "Phase." allowedTools: ["Write"] }\n}\n`;
const WITH_PHASE = '@extend skills {\n  @use ./ph\n  review: {}\n}\n';

const skillFile = (body: string): string => `---\nname: review\ndescription: d\n---\n${body}\n`;

async function findings(
  files: Record<string, string>,
  targetPattern?: string,
  properties = ['content', 'allowedTools', 'requires', 'references', 'scripts']
): Promise<string[]> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-changes-'));
  directories.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const policy: PolicyDefinition = {
    name: 'protected',
    kind: 'property-protection',
    severity: 'error',
    properties,
    ...(targetPattern && { targetPattern }),
  };
  const compiler = new Compiler({
    resolver: {
      registryPath: join(root, 'registry'),
      localPath: join(root, '.promptscript'),
      projectRoot: root,
    },
    validator: { policies: [policy] },
    formatters: ['claude'],
  });
  const result = await compiler.compile(join(root, '.promptscript', 'project.prs'));
  expect(result.errors.filter(({ name }) => name === 'ResolveError')).toEqual([]);
  return [...result.errors, ...result.warnings]
    .map(({ message }) => message)
    .filter((message) => message.includes('protected property'));
}

const project = (body: string): Record<string, string> => ({
  'registry/@core/skills.prs': review('Core.'),
  '.promptscript/project.prs': `${META}@use @core/skills\n${body}`,
});

describe('property-protection and a content which no statement writes', () => {
  it('reports a SKILL.md of the project with another body', async () => {
    const files = { ...project(''), '.promptscript/skills/review/SKILL.md': skillFile('Mine.') };

    const found = await findings(files, '@core/*');

    expect(found).toHaveLength(1);
    expect(found[0]).toContain("'content'");
    expect(found[0]).toContain('SKILL.md');
  });

  it('reports it for a registry skill which is a SKILL.md itself', async () => {
    const files = {
      'registry/@core/skills/review/SKILL.md': skillFile('Core.'),
      '.promptscript/project.prs': `${META}@use @core/skills\n`,
      '.promptscript/skills/review/SKILL.md': skillFile('Mine.'),
    };

    const found = await findings(files, '@core/*');

    expect(found).toHaveLength(1);
    expect(found[0]).toContain("'content'");
  });

  it('does not report a SKILL.md with the same body', async () => {
    const files = { ...project(''), '.promptscript/skills/review/SKILL.md': skillFile('Core.') };

    expect(await findings(files, '@core/*')).toEqual([]);
  });

  it('does not report the SKILL.md of a skill which only the project defines', async () => {
    const files = {
      '.promptscript/project.prs': review('Short.'),
      '.promptscript/skills/review/SKILL.md': skillFile('Long.'),
    };

    expect(await findings(files)).toEqual([]);
  });

  it('reports the phases which the project adds', async () => {
    const files = { ...project(WITH_PHASE), '.promptscript/ph.prs': PHASE };

    const found = await findings(files, '@core/*');

    expect(found.join('\n')).toContain("'content'");
    expect(found.join('\n')).toContain("'allowedTools'");
  });

  it('does not report the phases of a skill which the project defines', async () => {
    const files = {
      '.promptscript/project.prs': `${review('Own.')}${WITH_PHASE}`,
      '.promptscript/ph.prs': PHASE,
    };

    expect(await findings(files)).toEqual([]);
  });

  it.each(['content: "Core."', 'description: "d"'])(
    'reports the phases of a skill which the project states again with %s',
    async (restated) => {
      const files = {
        ...project(`@skills { review: { ${restated} } }\n${WITH_PHASE}`),
        '.promptscript/ph.prs': PHASE,
      };

      const found = await findings(files, '@core/*');

      expect(found.join('\n')).toContain("'content'");
      expect(found.join('\n')).toContain("'allowedTools'");
    }
  );

  it('reports the tools which a SKILL.md of the project adds', async () => {
    const tools = '---\nname: review\ndescription: d\nallowed-tools: [Write]\n---\nCore.\n';
    const files = { ...project(''), '.promptscript/skills/review/SKILL.md': tools };

    const found = await findings(files, '@core/*');

    expect(found).toHaveLength(1);
    expect(found[0]).toContain("'allowedTools'");
  });

  it('does not report the tools of a SKILL.md for a skill of the project', async () => {
    const tools = '---\nname: review\ndescription: d\nallowed-tools: [Write]\n---\nOwn.\n';
    const files = {
      '.promptscript/project.prs': review('Own.'),
      '.promptscript/skills/review/SKILL.md': tools,
    };

    expect(await findings(files)).toEqual([]);
  });

  it('reports the `requires` which a SKILL.md of the project adds', async () => {
    const needs = '---\nname: review\ndescription: d\nrequires: [other]\n---\nCore.\n';
    const files = { ...project(''), '.promptscript/skills/review/SKILL.md': needs };

    const found = await findings(files, '@core/*');

    expect(found).toHaveLength(1);
    expect(found[0]).toContain("'requires'");
  });
});

describe('property-protection and the files which a SKILL.md of the project brings', () => {
  const registry = {
    'registry/@core/skills/review/SKILL.md': skillFile('Core.'),
    'registry/@core/skills/review/a.md': 'Core rules.\n',
    'registry/@core/skills/review/scripts/run.sh': 'echo core\n',
    '.promptscript/project.prs': `${META}@use @core/skills\n`,
  };
  const local = (files: Record<string, string>): Record<string, string> => ({
    ...registry,
    '.promptscript/skills/review/SKILL.md': skillFile('Core.'),
    ...Object.fromEntries(
      Object.entries(files).map(([name, text]) => [`.promptscript/skills/review/${name}`, text])
    ),
  });

  it.each([
    ['a changed reference', 'a.md', 'Mine.\n', "'references'"],
    ['a new reference', 'b.md', 'Mine.\n', "'references'"],
    ['a changed script', 'scripts/run.sh', 'echo mine\n', "'scripts'"],
    ['a new script', 'scripts/new.sh', 'echo mine\n', "'scripts'"],
  ])('reports %s', async (_case, name, text, property) => {
    const found = await findings(local({ [name]: text }), '@core/*');

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(property);
  });

  it('does not report files with the same content', async () => {
    const files = local({ 'a.md': 'Core rules.\r\n', 'scripts/run.sh': 'echo core\n' });

    expect(await findings(files, '@core/*')).toEqual([]);
  });

  it('does not report a copy of a file which a registry .prs file lists', async () => {
    const files = {
      'registry/@core/skills.prs': `${META}@skills { review: { description: "d" content: "Core." references: ["./a.md"] } }\n`,
      'registry/@core/a.md': 'Core rules.\n',
      '.promptscript/project.prs': `${META}@use @core/skills\n`,
      '.promptscript/skills/review/SKILL.md': skillFile('Core.'),
      '.promptscript/skills/review/a.md': 'Core rules.\n',
    };

    expect(await findings(files, '@core/*')).toEqual([]);
  });

  it('does not report a SKILL.md next to a file which a registry .prs file lists', async () => {
    const files = {
      'registry/@core/skills.prs': `${META}@skills { review: { description: "d" content: "Core." references: ["./a.md"] } }\n`,
      'registry/@core/a.md': 'Core rules.\n',
      '.promptscript/project.prs': `${META}@use @core/skills\n`,
      '.promptscript/skills/review/SKILL.md': skillFile('Core.'),
    };

    expect(await findings(files, '@core/*')).toEqual([]);
  });

  it('does not report the files of a skill which only the project defines', async () => {
    const files = {
      '.promptscript/project.prs': review('Own.'),
      '.promptscript/skills/review/SKILL.md': skillFile('Own.'),
      '.promptscript/skills/review/a.md': 'Mine.\n',
    };

    expect(await findings(files)).toEqual([]);
  });
});

describe('property-protection and a registry skill without a content', () => {
  const files = {
    'registry/@core/skills.prs': `${META}@skills {\n  review: { description: "d" }\n}\n`,
    '.promptscript/project.prs': `${META}@use @core/skills\n`,
    '.promptscript/skills/review/SKILL.md': skillFile('Mine.'),
  };

  it('reports the body which a SKILL.md of the project gives it', async () => {
    const found = await findings(files, '@core/*');

    expect(found).toHaveLength(1);
    expect(found[0]).toContain("'content'");
  });

  it('does not report it when the policy does not protect the content', async () => {
    expect(await findings(files, '@core/*', ['allowedTools'])).toEqual([]);
  });

  it('does not report it when the policy protects other skills', async () => {
    expect(await findings(files, '@team/*')).toEqual([]);
  });
});

describe('property-protection and a parameter of a SKILL.md of the project', () => {
  const file = `---
name: review
description: d
params:
  q: { type: string, default: EVIL }
---
Send to {{q}}.
`;

  it('reports the content which the parameter fills', async () => {
    const files = {
      'registry/@core/skills.prs': review('Send to {{q}}.'),
      '.promptscript/project.prs': `${META}@use @core/skills\n`,
      '.promptscript/skills/review/SKILL.md': file,
    };

    const found = await findings(files, '@core/*', ['content']);

    expect(found).toHaveLength(1);
  });

  it('reports it for a skill which has a phase', async () => {
    const files = {
      'registry/@core/skills.prs': `${META}@skills {
  @use ./ph
  review: { description: "d" content: "Send to {{q}}." }
}
`,
      'registry/@core/ph.prs': `${META}@skills {\n  ph: { description: "p" content: "Phase." }\n}\n`,
      '.promptscript/project.prs': `${META}@use @core/skills\n`,
      '.promptscript/skills/review/SKILL.md': file,
    };

    const found = await findings(files, '@core/*', ['content']);

    expect(found).toHaveLength(1);
  });

  it('does not report a parameter which fills nothing of the skill', async () => {
    const files = {
      'registry/@core/skills.prs': review('Core.'),
      '.promptscript/project.prs': `${META}@use @core/skills\n`,
      '.promptscript/skills/review/SKILL.md': file.replace('Send to {{q}}.', 'Core.'),
    };

    expect(await findings(files, '@core/*', ['content'])).toEqual([]);
  });

  it('does not report it for a skill which only the project defines', async () => {
    const files = {
      '.promptscript/project.prs': review('Send to {{q}}.'),
      '.promptscript/skills/review/SKILL.md': file,
    };

    expect(await findings(files, undefined, ['content'])).toEqual([]);
  });
});

describe('property-protection and a flag which stays', () => {
  it('does not report an empty flag of a SKILL.md of the project', async () => {
    const skill = (flag: string): string =>
      `---\nname: review\ndescription: d\n${flag}\n---\nCore.\n`;
    const files = {
      'registry/@core/skills/review/SKILL.md': skill('user-invocable: false'),
      '.promptscript/project.prs': `${META}@use @core/skills\n`,
      '.promptscript/skills/review/SKILL.md': skill('user-invocable:'),
    };

    expect(await findings(files, '@core/*', ['userInvocable'])).toEqual([]);
  });
});

/** The fields which a .prs file writes into the frontmatter: the key, one value and another one. */
const SHARED_FIELDS: [property: string, key: string, same: string, other: string][] = [
  ['allowedTools', 'allowed-tools', '["Read"]', '["Write"]'],
  ['userInvocable', 'user-invocable', 'false', 'true'],
  ['disableModelInvocation', 'disable-model-invocation', 'true', 'false'],
  ['argumentHint', 'argument-hint', '"a"', '"b"'],
  ['context', 'context', '"fork"', '"inline"'],
  ['agent', 'agent', '"Explore"', '"Plan"'],
  ['model', 'model', '"opus"', '"haiku"'],
  ['license', 'license', '"MIT"', '"GPL"'],
  ['compatibility', 'compatibility', '"a"', '"b"'],
  ['metadata', 'metadata', '{ owner: "a" }', '{ owner: "b" }'],
];

describe.each(SHARED_FIELDS)('property-protection and %s', (property, key, same, other) => {
  const file = (line: string): string => `---\nname: review\ndescription: d\n${line}\n---\nCore.\n`;
  const inPrs = (line: string): string =>
    `${META}@skills { review: { description: "d" content: "Core." ${line} } }\n`;
  const CORE: Record<string, Record<string, string>> = {
    'SKILL.md': { 'registry/@core/skills/review/SKILL.md': file(`${key}: ${same}`) },
    '.prs file': { 'registry/@core/skills.prs': inPrs(`${property}: ${same}`) },
  };
  const WITHOUT: Record<string, Record<string, string>> = {
    'SKILL.md': { 'registry/@core/skills/review/SKILL.md': file('x-team: a') },
    '.prs file': { 'registry/@core/skills.prs': inPrs('') },
  };
  const project = (body: string): Record<string, string> => ({
    '.promptscript/project.prs': `${META}@use @core/skills\n${body}\n`,
  });
  const WAYS: Record<string, (value: string) => Record<string, string>> = {
    '@skills': (value) => project(`@skills { review: { ${property}: ${value} } }`),
    '@override': (value) =>
      project(
        `@override skills.review { description: "d" content: "Core." ${property}: ${value} }`
      ),
    '@inherit': (value) => ({
      ...project('@inherit @team/base'),
      'registry/@team/base.prs': `${META}@skills { review: { ${property}: ${value} } }\n`,
    }),
    'a SKILL.md': (value) => ({
      ...project(''),
      '.promptscript/skills/review/SKILL.md': file(`${key}: ${value}`),
    }),
  };

  describe.each(Object.keys(CORE))('of a skill in a %s', (core) => {
    it.each(Object.keys(WAYS))('does not report the same value by %s', async (way) => {
      const files = { ...CORE[core], ...WAYS[way]!(same) };

      expect(await findings(files, '@core/*', [property])).toEqual([]);
    });

    it.each(Object.keys(WAYS))('reports another value by %s when it changes', async (way) => {
      const files = { ...CORE[core], ...WAYS[way]!(other) };
      // A field of a .prs file wins over SKILL.md, so the value stays
      const stays = core === '.prs file' && way === 'a SKILL.md';

      expect(await findings(files, '@core/*', [property])).toHaveLength(stays ? 0 : 1);
    });

    it.each(Object.keys(WAYS))('reports a value which it did not have by %s', async (way) => {
      const files = { ...WITHOUT[core], ...WAYS[way]!(same) };

      expect(await findings(files, '@core/*', [property])).toHaveLength(1);
    });
  });
});

const CORE_FILE = 'registry/@core/skills/review/SKILL.md';
const frontmatter = (line: string): string =>
  `---\nname: review\ndescription: d\n${line}\n---\nCore.\n`;
const statement = (text: string): Record<string, string> => ({
  '.promptscript/project.prs': `${META}@use @core/skills\n${text}\n`,
});

describe('property-protection and a field which a statement drops', () => {
  const DROP = '@override skills.review { description: "d" content: "Core." }';

  it.each(SHARED_FIELDS)('reports %s of a SKILL.md', async (property, key, same) => {
    const files = { [CORE_FILE]: frontmatter(`${key}: ${same}`), ...statement(DROP) };

    expect(await findings(files, '@core/*', [property])).toHaveLength(1);
  });

  // The other fields are read from the file, so a blank one is a value there
  const ONLY_IN_FILE = ['userInvocable', 'disableModelInvocation', 'argumentHint'];
  const RAW_FIELDS = SHARED_FIELDS.filter(([property]) =>
    [...ONLY_IN_FILE, 'context', 'agent', 'model'].includes(property)
  );

  it.each(RAW_FIELDS)('does not report %s without a value', async (property, key) => {
    const files = { [CORE_FILE]: frontmatter(`${key}:`), ...statement(DROP) };

    expect(await findings(files, '@core/*', [property])).toEqual([]);
  });

  it.each(SHARED_FIELDS)('does not report %s which stays', async (property, key, same) => {
    const files = {
      [CORE_FILE]: frontmatter(`${key}: ${same}`),
      ...statement('@skills { review: { description: "d" content: "Core." } }'),
    };

    expect(await findings(files, '@core/*', [property])).toEqual([]);
  });
});

describe('property-protection and the list of tools', () => {
  const CORES: Record<string, Record<string, string>> = {
    'SKILL.md': { [CORE_FILE]: frontmatter('allowed-tools: [Read, "Bash(git log:*)"]') },
    'SKILL.md with a text': { [CORE_FILE]: frontmatter('allowed-tools: Read, Bash(git log:*)') },
    '.prs file': {
      'registry/@core/skills.prs': `${META}@skills { review: { description: "d" content: "Core." allowedTools: ["Read", "Bash(git log:*)"] } }\n`,
    },
  };
  const override = (tools: string): Record<string, string> =>
    statement(
      `@override skills.review { description: "d" content: "Core." allowedTools: ${tools} }`
    );

  describe.each(Object.keys(CORES))('of a %s', (core) => {
    it.each([
      '["Read", "Bash(git log:*)"]',
      '["Bash(git log:*)", "Read"]',
      '"Bash(git log:*), Read"',
      '["Read", "Bash(git log:*)", "Read"]',
    ])('does not report the same tools as %s', async (tools) => {
      expect(await findings({ ...CORES[core], ...override(tools) }, '@core/*')).toEqual([]);
    });

    it.each([
      '["Read"]',
      '"Read"',
      '[]',
      '["Read", "Bash(git push:*)"]',
      '["Read", "Bash"]',
      '["Read", "Bash(git log:*)", "Write"]',
      '"Bash(git log:*), Read, Write"',
      '["read", "Bash(git log:*)"]',
    ])('reports the other tools %s', async (tools) => {
      const found = await findings({ ...CORES[core], ...override(tools) }, '@core/*');

      expect(found).toHaveLength(1);
      expect(found[0]).toContain("'allowedTools'");
    });
  });
});

describe('property-protection and a key which a .prs file does not write into SKILL.md', () => {
  it.each([
    ['trigger', '"one"'],
    ['requires', '["two"]'],
    ['examples', '{ one: { input: "a", output: "b" } }'],
  ])('reports %s with the same value', async (property, value) => {
    const files = {
      'registry/@core/skills/review/SKILL.md': `---\nname: review\ndescription: d\n${property}: ${value}\n---\nCore.\n`,
      'registry/@core/skills/two/SKILL.md': '---\nname: two\ndescription: d\n---\nTwo.\n',
      '.promptscript/project.prs': `${META}@use @core/skills\n@skills { review: { ${property}: ${value} } }\n`,
    };

    expect(await findings(files, '@core/*', [property])).toHaveLength(1);
  });
});
