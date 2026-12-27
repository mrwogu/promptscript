import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  blockBodyToContent,
  noopLogger,
  TEXT_PARTS,
  type BlockBody,
  type SourceLocation,
  type Value,
} from '@promptscript/core';
import { Resolver } from '../resolver.js';

const PHASES = {
  'one.prs':
    '@skills { one: { description: "1" content: "1" allowedTools: ["T1"] references: ["./1.md"] } }\n',
  'two.prs': '@skills { two: { description: "2" content: "2" allowedTools: ["T2", "Read"] } }\n',
  'plain.prs': '@skills { plain: { description: "3" content: "3" } }\n',
};
const WITH_TOOLS = 'allowed-tools:\n  - Read\nreferences:\n  - ./own.md\n';
const block = (skill: string, ...phases: string[]): string => {
  const uses = phases.map((name) => `  @use ./${name}\n`).join('');
  return `@skills {\n  disk: { ${skill} }\n${uses}}\n`;
};

/** The place of a field of the skill `disk`. */
const locOf = (
  block: { readonly body: BlockBody } | undefined,
  name: string
): SourceLocation | undefined => {
  const entry = block?.body.entries.find((item) => item.type === 'FieldEntry');
  const skill = entry?.type === 'FieldEntry' ? entry.value : undefined;
  return skill?.type === 'ObjectValueNode'
    ? skill.fields.find((field) => field.name === name)?.value.loc
    : undefined;
};

const EXTEND = '@extend skills.disk { allowedTools: ["T1"] }\n';
const WITH_PHASE = { 'base.prs': block('', 'one') };

describe.each(['1.2.0', '1.7.0'])('phases and the lists of a SKILL.md, syntax %s', (syntax) => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-composed-tools-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  const skillOf = async (
    files: Record<string, string>,
    frontmatter = WITH_TOOLS,
    folder = 'skills/disk',
    head = `name: disk\ndescription: d\n${frontmatter}`
  ): Promise<{
    skill: Record<string, Value>;
    tools: string | undefined;
    warnings: string[];
    places: (text: string) => string[];
  }> => {
    const sources = Object.entries({ ...PHASES, ...files }).map(([name, text]) => [
      name,
      name.endsWith('.prs') ? `@meta { id: "t" syntax: "${syntax}" }\n${text}` : text,
    ]);
    const skillFiles = [
      [`${folder}/SKILL.md`, `---\n${head}---\n\nBody\n`],
      [`${folder}/own.md`, 'Own\n'],
      ['1.md', 'One\n'],
    ];
    for (const [name, text] of [...sources, ...skillFiles] as [string, string][]) {
      const path = join(root, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text);
    }
    const warnings: string[] = [];
    const resolver = new Resolver({
      registryPath: join(root, 'registry'),
      projectRoot: root,
      localPath: root,
      logger: { ...noopLogger, warn: (message) => warnings.push(message) },
    });

    const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));

    expect(errors).toEqual([]);
    const block = canonicalAst?.blocks.find(({ name }) => name === 'skills');
    const content = block && blockBodyToContent(block.body);
    const skills = content?.type === 'ObjectContent' ? content.properties : {};
    const skill = skills['disk'] as Record<string, Value>;
    expect(skill).not.toHaveProperty('__phaseTools');
    const tools = /allowed-tools:\n((?: {2}- .*\n?)*)/.exec(String(skill['__rawFrontmatter']));
    const loc = locOf(block, '__rawFrontmatter');
    const places = (text: string): string[] =>
      (loc?.[TEXT_PARTS] ?? [])
        .filter((part) => part.text.includes(text))
        .map((part) => part.loc.file.slice(root.length + 1));
    return { skill, tools: tools?.[1]?.replaceAll(/[-\s"]+/g, ' ').trim(), places, warnings };
  };

  it.each<[string, Record<string, string>, string[]]>([
    ['one phase', { 'project.prs': block('', 'one') }, ['Read', 'T1']],
    ['two phases', { 'project.prs': block('', 'one', 'two') }, ['Read', 'T1', 'T2']],
    ['a phase without tools', { 'project.prs': block('', 'plain') }, ['Read']],
    [
      'tools of the .prs file',
      { 'project.prs': block('allowedTools: ["Own"]', 'one') },
      ['Own', 'T1'],
    ],
    [
      'phases of a parent',
      { 'base.prs': block('', 'one'), 'project.prs': '@inherit ./base\n' },
      ['Read', 'T1'],
    ],
    [
      'phases in two layers',
      { 'base.prs': block('', 'one'), 'project.prs': `@inherit ./base\n${block('', 'two')}` },
      ['Read', 'T1', 'T2'],
    ],
    [
      'tools which an extend replaces',
      { 'project.prs': `${block('', 'one')}@extend skills.disk { allowedTools: ["New"] }\n` },
      ['New'],
    ],
    [
      'an extend with the tools of the phase',
      { 'project.prs': `${block('', 'one')}${EXTEND}` },
      ['T1'],
    ],
    [
      'an extend of the skill block with the tools of the phase',
      { 'project.prs': `${block('', 'one')}@extend skills { disk: { allowedTools: ["T1"] } }\n` },
      ['T1'],
    ],
    [
      'a phase which adds a tool that a parent removed',
      {
        'base.prs': `${block('', 'one')}@extend skills.disk { allowedTools: ["!T1"] }\n`,
        'project.prs': `@inherit ./base\n${block('', 'one')}`,
      },
      ['Read', 'T1'],
    ],
    [
      'an extend of a parent with the tools of the phase',
      { ...WITH_PHASE, 'project.prs': `@inherit ./base\n${EXTEND}` },
      ['T1'],
    ],
    [
      'an extend of an alias with the tools of the phase',
      {
        ...WITH_PHASE,
        'project.prs': `@use ./base as b\n${EXTEND.replace('skills', 'b.skills')}`,
      },
      ['T1'],
    ],
    [
      'an override with the tools of the phase',
      {
        ...WITH_PHASE,
        'project.prs': '@inherit ./base\n@override skills.disk.allowedTools { ["T1"] }\n',
      },
      ['T1'],
    ],
    [
      'an entry over a parent, whose list is added',
      {
        ...WITH_PHASE,
        'project.prs': '@inherit ./base\n@skills { disk: { allowedTools: ["T1"] } }\n',
      },
      ['Read', 'T1'],
    ],
    [
      'an entry over a parent with another tool',
      {
        ...WITH_PHASE,
        'project.prs': '@inherit ./base\n@skills { disk: { allowedTools: ["New"] } }\n',
      },
      ['Read', 'T1', 'New'],
    ],
    [
      'an extend of another field',
      { 'project.prs': `${block('', 'one')}@extend skills.disk { license: "MIT" }\n` },
      ['Read', 'T1'],
    ],
  ])('should join the tools: %s', async (_name, files, expected) => {
    const { skill, tools, warnings } = await skillOf(files);

    expect(skill['allowedTools']).toEqual(expected);
    expect(tools).toBe(expected.join(' '));
    // Tools of a .prs file which are not the ones of SKILL.md are reported
    const isReplaced = !expected.includes('Read') || expected.includes('New');
    expect(warnings).toHaveLength(isReplaced ? 1 : 0);
    if (isReplaced) expect(warnings[0]).toContain("Skill 'disk': allowedTools in ");
  });

  it.each([
    ['a mapping in blocks', undefined],
    ['a mapping in one line', '{ name: disk, description: d, allowed-tools: [Read] }\n'],
  ])('should place each tool in the frontmatter: %s', async (_name, head) => {
    const files = {
      'one.prs':
        '@skills { one: { description: "1" content: "1" allowedTools: ["T1", "T\u0001"] } }\n',
      'project.prs': block('', 'one'),
    };

    const { places } = await skillOf(files, WITH_TOOLS, 'skills/disk', head);

    expect(places('Read')).toEqual(['skills/disk/SKILL.md']);
    expect(places('T1')).toEqual(['one.prs']);
  });

  it.each<[string, string, string, boolean, string?]>([
    ['own tools which differ', 'allowedTools: ["Read", "B"]', 'one', true],
    ['a tool of its own and a phase with the one of the file', 'allowedTools: ["B"]', 'read', true],
    ['own tools which are the same', 'allowedTools: ["Read"]', 'one', false],
    ['an own tool which a phase has too', 'allowedTools: ["Read", "T1"]', 'one', true],
    [
      'a tool of the file which only a phase has too',
      'allowedTools: ["Read"]',
      'one',
      true,
      'allowed-tools: [Read, T1]\n',
    ],
    ['no own tools', '', 'one', false],
    ['no own tools and a phase with the one of the file', '', 'read', false],
  ])('should compare only the tools of the skill itself: %s', async (...row) => {
    const [, tools, phase, isReported, frontmatter] = row;
    const files = {
      'read.prs': '@skills { read: { description: "r" content: "r" allowedTools: ["Read"] } }\n',
      'project.prs': `@skills {\n  disk: {\n    ${tools}\n  }\n  @use ./${phase}\n}\n`,
    };

    const { warnings } = await skillOf(files, frontmatter);

    expect(warnings).toHaveLength(isReported ? 1 : 0);
    if (isReported) expect(warnings[0]).toContain('project.prs:4');
  });

  it('should write the tools of phases when the file has none', async () => {
    const { skill, tools, warnings } = await skillOf({ 'project.prs': block('', 'one') }, '');

    expect(skill['allowedTools']).toEqual(['T1']);
    expect(tools).toBe('T1');
    expect(warnings).toEqual([]);
  });

  it.each([
    ['no tools, a phase with tools', '5', 'one', ['Read', 'T1']],
    ['no tools, a phase without tools', '5', 'plain', ['Read']],
    ['a text, a phase with tools', '"Own"', 'one', ['Own', 'T1']],
    ['a text, a phase without tools', '"Own"', 'plain', ['Own']],
    ['a text block', '"""Own Bash(a b), Two"""', 'one', ['Own', 'Bash(a b)', 'Two', 'T1']],
  ])('should read allowedTools which are no list: %s', async (_name, value, phase, expected) => {
    const { skill } = await skillOf({ 'project.prs': block(`allowedTools: ${value}`, phase) });

    const raw = parse(String(skill['__rawFrontmatter'])) as Record<string, unknown>;
    expect(raw['allowed-tools']).toEqual(expected);
  });

  it.each([
    ['Bash(git add:*) Read', ['Bash(git add:*)', 'Read', 'T1']],
    ['Read, Grep', ['Read', 'Grep', 'T1']],
    ['Bash(a b, c (d e)), Read Grep', ['Bash(a b, c (d e))', 'Read', 'Grep', 'T1']],
    ['Read Bash(git add', ['Read', 'Bash(git', 'add', 'T1']],
  ])('should split the tools of the file: %s', async (written, expected) => {
    const files = { 'project.prs': block('', 'one') };

    const { skill } = await skillOf(files, `allowed-tools: "${written}"\n`);

    expect(skill['allowedTools']).toEqual(expected);
    const raw = parse(String(skill['__rawFrontmatter'])) as Record<string, unknown>;
    expect(raw['allowed-tools']).toEqual(expected);
  });

  it.each([
    ['of a phase', '', ['Read', 'T1']],
    ['of an extend', EXTEND, ['T1']],
    ['of an extend without tools', '@extend skills.disk { allowedTools: [] }\n', []],
  ])('should write the tools of a skill with new content: %s', async (_name, extend, expected) => {
    const files = {
      'base.prs': '@use ./imported/disk\n',
      'project.prs': `@inherit ./base\n${block('content: "N"', 'one')}${extend}`,
    };

    const { skill } = await skillOf(files, WITH_TOOLS, 'imported/disk');

    expect(skill['allowedTools']).toEqual(expected);
    const raw = parse(String(skill['__rawFrontmatter'])) as Record<string, unknown>;
    expect(raw['allowed-tools']).toEqual(expected);
  });

  it('should keep the tools of a phase when a local file replaces the imported one', async () => {
    const files = {
      'registry/@company/one.prs': PHASES['one.prs'],
      'registry/@company/1.md': 'One\n',
      'registry/@company/lib.prs': '@use ./disk\n',
      'registry/@company/base.prs': `@inherit ./lib\n${block('', 'one')}`,
      'project.prs': '@inherit @company/base\n',
    };
    await skillOf(files, WITH_TOOLS, 'registry/@company/disk');

    const { skill, tools } = await skillOf(files, WITH_TOOLS.replace('- Read', '- Own\n  - Read'));

    expect(skill['allowedTools']).toEqual(['Own', 'Read', 'T1']);
    expect(tools).toBe('Own Read T1');
  });

  const remove = (...tools: string[]): string =>
    `@extend skills.disk { allowedTools: ${JSON.stringify(tools)} }\n`;

  it.each<[string, Record<string, string>, string[]]>([
    [
      'in a parent',
      { 'base.prs': block('', 'one') + remove('!Read'), 'project.prs': '@inherit ./base\n' },
      ['T1'],
    ],
    ['the tool of the file', { 'project.prs': block('', 'one') + remove('!Read') }, ['T1']],
    ['the tool of the phase', { 'project.prs': block('', 'one') + remove('!T1') }, ['Read']],
    ['and adds one', { 'project.prs': block('', 'one') + remove('!Read', 'New') }, ['T1', 'New']],
    ['an unknown tool', { 'project.prs': block('', 'one') + remove('!Else') }, ['Read', 'T1']],
    [
      'after another extend',
      { 'project.prs': block('', 'one') + remove('New', 'Old') + remove('!Old') },
      ['New'],
    ],
    [
      'and a later one adds it again',
      { 'project.prs': block('', 'one') + remove('!Read') + remove('!T1', 'Read') },
      ['Read'],
    ],
    [
      'of a parent',
      { ...WITH_PHASE, 'project.prs': `@inherit ./base\n${remove('!Read')}` },
      ['T1'],
    ],
    [
      'of a .prs list',
      { 'project.prs': block('allowedTools: ["Own", "Two"]', 'one') + remove('!Two') },
      ['Own', 'T1'],
    ],
    [
      'at the path of the list',
      {
        'project.prs': `${block('', 'one')}@extend skills.disk.allowedTools {\n- "!Read"\n}\n`,
      },
      ['T1'],
    ],
    [
      'of a phase which an extend of the skill adds',
      {
        'project.prs': `@skills { disk: {} }\n@extend skills.disk {\n  @use ./two\n}\n${remove('!T2')}`,
      },
      ['Read'],
    ],
    [
      'of a skill without phases',
      { 'project.prs': `@skills { disk: {} }\n${remove('!Read', 'New')}` },
      ['New'],
    ],
  ])('should remove a tool with a ! in an extend: %s', async (_name, files, expected) => {
    const { skill, tools } = await skillOf(files);

    expect(skill['allowedTools']).toEqual(expected);
    expect(tools).toBe(expected.join(' '));
    expect(skill).not.toHaveProperty('__removedTools');
  });

  describe.each([
    ['imports the skill', '@use ./imported/disk\n'],
    ['declares the skill', '@skills { disk: { description: "d" } }\n'],
    ['adds a phase', block('', 'plain')],
  ])('a base which removes a tool of an own file and %s', (_name, source) => {
    const OWN = WITH_TOOLS.replace('- Read', '- Read\n  - Own');
    const base = {
      'imported/disk/SKILL.md': '---\nname: disk\nallowed-tools: [Read]\n---\n\nImported\n',
      'base.prs': source + remove('!Read'),
    };

    it.each<[string, string, string[]]>([
      ['@inherit', '@inherit ./base\n', ['Own']],
      ['@use', '@use ./base\n', ['Own']],
      ['a removal of the project', `@inherit ./base\n${remove('!Own')}`, []],
    ])('should win and be reported: %s', async (_way, project, expected) => {
      const { skill, tools, warnings } = await skillOf({ ...base, 'project.prs': project }, OWN);

      expect(skill['allowedTools']).toEqual(expected);
      expect(tools ?? '').toBe(expected.join(' '));
      // The project cannot get the tool back with its SKILL.md, so no warning asks for it there
      expect(warnings).toEqual([expect.stringContaining('.prs:')]);
      expect(warnings[0]).toContain('differ from allowed-tools in');
    });

    it.each([
      ['an entry', '@skills { disk: { allowedTools: ["Read"] } }\n'],
      ['an @extend', remove('!Else', 'Read')],
    ])('should be undone by the project with %s', async (_way, change) => {
      const files = { ...base, 'project.prs': `@inherit ./base\n${change}` };

      const { skill, warnings } = await skillOf(files, OWN);

      expect([...(skill['allowedTools'] as string[])].sort()).toEqual(['Own', 'Read']);
      expect(warnings).toEqual([]);
    });
  });

  it('should join the references', async () => {
    const { skill, warnings } = await skillOf({ 'project.prs': block('', 'one') });

    expect(skill['references']).toEqual(['own.md', './1.md']);
    expect(warnings).toEqual([]);
  });

  it('should leave the frontmatter of a skill without phases', async () => {
    const { skill, tools, warnings } = await skillOf({ 'project.prs': '@skills { disk: {} }\n' });

    expect(skill['allowedTools']).toEqual(['Read']);
    expect(tools).toBe('Read');
    expect(warnings).toEqual([]);
  });
});
