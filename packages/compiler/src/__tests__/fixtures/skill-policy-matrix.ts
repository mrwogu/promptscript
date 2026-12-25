import type { PolicyDefinition } from '@promptscript/core';

/**
 * Every statement which gives or changes a value of a skill, in a file of each place, over a
 * definition of each registry. Shared with the browser compiler spec.
 *
 * The invariant: a change is judged by every file which gives the value, and by the file
 * whose statement replaces it. An argument of a `@use` or `@inherit` line of the project
 * itself changes nothing the template did not ask for.
 */
export interface MatrixRow {
  name: string;
  policy: PolicyDefinition;
  files: Record<string, string>;
  /** Number of findings */
  findings: number;
}

type Place = 'project' | '@core' | '@team' | '@other';

const LAYERS: readonly Place[] = ['@core', '@team', '@other'];
const LISTED: readonly Place[] = ['@core', '@team'];

const meta = (body: string, params = ''): string =>
  `@meta { id: "x" syntax: "1.7.0"${params} }\n${body}`;
const skill = (content: string): string =>
  `@skills {\n  a: { description: "d" content: "${content}" }\n}\n`;

interface Statement {
  /** Files of the project, with the statement in a file of `by` which changes `defined` */
  files(by: Place, defined: Place): Record<string, string>;
  /** The places of the files which take part in the change, one for each file */
  sources(by: Place, defined: Place): Place[];
  /** Whether the change replaces the definition of `defined` */
  replacesDefined: boolean;
  /** Whether a statement of the project is no change of its own */
  isArgument?: boolean;
}

/** The statement in the project, or in a file of a registry which the project imports. */
function placed(by: Place, body: string, definition: Record<string, string>): MatrixRow['files'] {
  if (by === 'project') return { ...definition, 'project.prs': meta(body) };
  return {
    ...definition,
    [`${by}/change.prs`]: meta(body),
    'project.prs': meta(`@use ${by}/change\n`),
  };
}

/** The `@skills` block with a text next to its skills. */
const withText = (block: string): string => block.replace('\n}\n', '\n  """\n  Notes.\n  """\n}\n');

/** A skill `a` of the file itself, composed with the one which `path` names. */
const composed = (path: string): string =>
  skill('Own.').replace('\n}\n', `\n  @use ${path} as part\n}\n`);

const definitionOf = (defined: Place): Record<string, string> => ({
  [`${defined}/s.prs`]: meta(skill('c')),
});

const STATEMENTS: Record<string, Statement> = {
  'an @override': {
    files: (by, defined) =>
      placed(
        by,
        `@use ${defined}/s\n@override skills.a {\n  description: "d"\n  content: "P"\n}\n`,
        definitionOf(defined)
      ),
    sources: (by) => [by],
    replacesDefined: true,
  },
  'an @extend': {
    files: (by, defined) =>
      placed(by, `@use ${defined}/s\n@extend skills.a { content: "P" }\n`, definitionOf(defined)),
    sources: (by) => [by],
    replacesDefined: true,
  },
  'a @skills block over an inherited skill': {
    files: (by, defined) =>
      placed(by, `@inherit ${defined}/s\n${skill('P')}`, definitionOf(defined)),
    sources: (by) => [by],
    replacesDefined: true,
  },
  'an argument of a @use': {
    files: (by, defined) =>
      placed(by, `@use ${defined}/s(x: "P")\n`, {
        [`${defined}/s.prs`]: meta(skill('{{x}}'), ' params: { x: string }'),
      }),
    sources: (by) => [by],
    replacesDefined: true,
    isArgument: true,
  },
  'an argument of a @use of a @skills block with a text': {
    files: (by, defined) =>
      placed(by, `@use ${defined}/s(x: "P")\n`, {
        [`${defined}/s.prs`]: meta(withText(skill('{{x}}')), ' params: { x: string }'),
      }),
    sources: (by) => [by],
    replacesDefined: true,
    isArgument: true,
  },
  'an argument of an inline @use': {
    files: (by, defined) =>
      placed(by, composed(`${defined}/a(x: "P")`), {
        [`${defined}/a.prs`]: meta(skill('{{x}}'), ' params: { x: string }'),
      }),
    sources: (by) => [by],
    replacesDefined: true,
    isArgument: true,
  },
  'an @extend in a sub-skill which an inline @use composes': {
    files: (by, defined) => {
      const sub = by === 'project' ? 'sub/a.prs' : `${by}/a-changed/a.prs`;
      const path = by === 'project' ? './sub/a' : `${by}/a-changed/a`;
      return {
        ...definitionOf(defined),
        [sub]: meta(`@use ${defined}/s\n@extend skills.a { content: "P" }\n`),
        'project.prs': meta(composed(path)),
      };
    },
    sources: (by) => [by],
    replacesDefined: true,
  },
  'a later @inherit of a parent which passes the skill on': {
    files: (by, defined) => {
      const parent = by === 'project' ? 'parent.prs' : `${by}/parent.prs`;
      const path = by === 'project' ? './parent' : `${by}/parent`;
      return {
        ...definitionOf(defined),
        [parent]: meta(`@use ${defined}/s\n`),
        'project.prs': meta(`${skill('mine')}@inherit ${path}\n`),
      };
    },
    sources: (by, defined) => [by, defined],
    // It replaces the definition of the project
    replacesDefined: false,
  },
};

const POLICIES: Record<string, { policy: PolicyDefinition; finds: Judge }> = {
  'a registry-allowlist': {
    policy: {
      name: 'p',
      kind: 'registry-allowlist',
      severity: 'error',
      allowed: [...LISTED],
    },
    finds: (source) => source !== 'project' && !LISTED.includes(source),
  },
  'a property-protection of @core': {
    policy: {
      name: 'p',
      kind: 'property-protection',
      severity: 'error',
      properties: ['content'],
      targetPattern: '@core/*',
    },
    finds: (source, defined, statement) =>
      statement.replacesDefined &&
      defined === '@core' &&
      source !== '@core' &&
      !(statement.isArgument && source === 'project'),
  },
  'a layer-boundary': {
    policy: {
      name: 'p',
      kind: 'layer-boundary',
      severity: 'error',
      layers: [...LAYERS],
      maxDistance: 1,
    },
    finds: (source, defined, statement) =>
      statement.replacesDefined &&
      source !== 'project' &&
      Math.abs(LAYERS.indexOf(source) - LAYERS.indexOf(defined)) > 1,
  },
};

type Judge = (source: Place, defined: Place, statement: Statement) => boolean;

export function skillPolicyMatrix(): MatrixRow[] {
  const rows: MatrixRow[] = [];
  for (const [what, statement] of Object.entries(STATEMENTS)) {
    for (const by of ['project', ...LAYERS] as const) {
      for (const defined of LAYERS) {
        for (const [kind, { policy, finds }] of Object.entries(POLICIES)) {
          rows.push({
            name: `${what}, in a file of ${by}, over ${defined}, with ${kind}`,
            policy,
            files: statement.files(by, defined),
            findings: statement
              .sources(by, defined)
              .filter((source) => finds(source, defined, statement)).length,
          });
        }
      }
    }
  }
  return rows;
}
