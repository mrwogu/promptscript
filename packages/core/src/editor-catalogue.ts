import { type CanonicalAgentField } from './agent-capabilities.js';
import {
  BLOCK_TYPES,
  type BlockTypeName,
  type ExampleDefinition,
  type GovernanceMeta,
  type SkillDefinition,
} from './types/index.js';
import {
  getMinimumVersionForBlock,
  getMinimumVersionForFeature,
  LATEST_SYNTAX_VERSION,
  SYNTAX_FEATURES,
} from './syntax-versions.js';

/** @internal Source fields offered by editors. */
export interface EditorField {
  readonly type: string;
  readonly description: string;
}

/** @internal Snippets include the leading @ and use numbered tab stops. */
export interface EditorDirective {
  readonly name: string;
  readonly description: string;
  readonly snippet: string;
  readonly minimumVersion: string;
  /** A populated snippet can require a newer feature than the block itself. */
  readonly snippetVersion: string;
  readonly reference: string;
  readonly fields?: Readonly<Record<string, EditorField>>;
  /** Fields inside a user-named object, such as a hook or skill. */
  readonly entryFields?: Readonly<Record<string, EditorField>>;
}

function field(type: string, description: string): EditorField {
  return { type, description };
}

const GOVERNANCE = {
  risk: field('string', 'Risk level of the prompt.'),
  owner: field('string', 'Team or person responsible for the prompt.'),
  domain: field('string', 'Business domain of the prompt.'),
  dataClasses: field('string[]', 'Classes of data the prompt handles.'),
  reviewers: field('string[]', 'People or teams that review changes.'),
} satisfies Record<keyof GovernanceMeta, EditorField>;

const TARGETS = field('object', 'Overrides for individual targets.');
const ONLY_FOR = field(
  'string[] | string',
  'Targets which get this entry, all without it. Needs syntax 1.8.0.'
);
const TIMEOUT = field('number', 'Timeout in milliseconds.');
const COMMAND = field('string[]', 'Executable followed by its arguments.');
const SERVERS = field('string[]', 'Names of configured MCP servers.');
const SKILLS = field('string[]', 'Names of available skills.');

const SHORTCUT = {
  body: ' {\n  "/${1:review}": "${2:Review the code}"\n}',
  entryFields: {
    description: field('string', 'Description in the prompt picker.'),
    content: field('string', 'Instructions for the command.'),
    prompt: field('boolean', 'Generate a GitHub Copilot prompt file.'),
    mode: field('string', 'Prompt execution mode.'),
    tools: field('string[]', 'Tools available in agent mode.'),
    steps: field('string[]', 'Ordered workflow steps.'),
    argumentHint: field('string', 'Hint for the arguments of the command.'),
    agent: field('string', 'Agent which runs the command.'),
    model: field('string', 'Model used by the command.'),
    allowedTools: field('string[]', 'Tools the command may use.'),
    handoffs: field('object[]', 'Delegations to other agents.'),
    onlyFor: ONLY_FOR,
  },
};

interface Definition extends Pick<EditorDirective, 'description' | 'fields' | 'entryFields'> {
  body: string;
  snippetVersion?: string;
}

interface Control extends Definition {
  anchor: string;
  minimumVersion?: string;
}

const textBlock = (placeholder: string): string => ` {\n  """\n  \${1:${placeholder}}\n  """\n}`;

const CONTROLS: Record<string, Control> = {
  meta: {
    anchor: 'meta-block-required',
    fields: {
      id: field('string', 'Unique identifier for this file.'),
      syntax: field('string', 'PromptScript syntax version.'),
      org: field('string', 'Organization name.'),
      team: field('string', 'Team name.'),
      tags: field('string[]', 'Tags for this file.'),
      description: field('string', 'Description used in agent frontmatter.'),
      params: field('object', 'Template parameter definitions.'),
      ...GOVERNANCE,
    },
    snippetVersion: LATEST_SYNTAX_VERSION,
    description: 'Define metadata for the PromptScript file.',
    body: ` {\n  id: "\${1:my-project}"\n  syntax: "${LATEST_SYNTAX_VERSION}"\n}`,
  },
  inherit: {
    anchor: 'inherit-declaration',
    description: 'Inherit from another PromptScript file.',
    body: ' ./${1:base}',
  },
  use: {
    anchor: 'use-declaration',
    description: 'Import and merge directives from another file.',
    body: ' ./${1:rules}',
  },
  extend: {
    anchor: 'extend-block',
    description: 'Add to an inherited or imported block.',
    body: ' ${1:standards} {\n  ${2:testing}: ["${3:Write unit tests}"]\n}',
  },
  override: {
    minimumVersion: getMinimumVersionForFeature(SYNTAX_FEATURES.EXPLICIT_OVERRIDE)!,
    anchor: 'atomic-replacement-with-override',
    description: 'Replace a part of an inherited or imported block.',
    body: ' ${1:standards.testing} {\n  ${2:framework}: "${3:Vitest}"\n}',
  },
  header: {
    minimumVersion: getMinimumVersionForFeature(SYNTAX_FEATURES.SECTION_HEADER_OVERRIDE)!,
    anchor: 'generated-section-headers',
    description: 'Override a generated section title inside a block.',
    body: ' "${1:Title}"',
  },
};

// The type makes a new block fail the build until it has a snippet
const BLOCKS: Record<BlockTypeName, Definition> = {
  identity: {
    description: "Define the assistant's role and responsibilities.",
    body: textBlock('You are a helpful assistant.'),
  },
  context: {
    // Other keys are printed too. These are the ones which formatters know.
    fields: {
      project: field('string', 'Name or summary of the project.'),
      languages: field('string[]', 'Programming languages.'),
      runtime: field('string', 'Runtime of the project.'),
      monorepo: field('object', 'Tool and package manager of the monorepo.'),
      techStack: field('string[]', 'Technologies in use.'),
      architecture: field('string', 'Architecture overview.'),
      frameworks: field('string[]', 'Frameworks in use.'),
    },
    description: 'Provide contextual information.',
    body: textBlock('Describe the project.'),
  },
  standards: {
    // Any category name works. These have their own section in an output.
    fields: {
      git: field('object', 'Commit and branch conventions.'),
      config: field('object', 'Tool configuration.'),
      documentation: field('object | string | string[]', 'Documentation standards.'),
      diagrams: field('object', 'Diagram preferences.'),
    },
    description: 'Define coding standards and guidelines.',
    body: ' {\n  ${1:code}: ["${2:Use strict mode}"]\n}',
  },
  restrictions: {
    description: 'List actions the assistant must avoid.',
    body: ' {\n  - "${1:Never commit secrets}"\n}',
  },
  knowledge: {
    description: 'Add reference documentation.',
    body: textBlock('Facts which the AI should know.'),
  },
  shortcuts: {
    description: 'Define custom command shortcuts.',
    ...SHORTCUT,
  },
  commands: {
    description: 'Define custom commands as an alias of @shortcuts.',
    ...SHORTCUT,
  },
  guards: {
    fields: {
      globs: field('string[]', 'File patterns for path-specific instructions.'),
      maxFileSize: field('number', 'Maximum file size.'),
      allowedLanguages: field('string[]', 'Permitted languages.'),
      activation: field('string', 'When Antigravity applies the rules (model or manual).'),
    },
    entryFields: {
      applyTo: field('string[]', 'Glob patterns that select files.'),
      paths: field('string[]', 'Alias for applyTo.'),
      description: field('string', 'Description of these rules.'),
      content: field('string', 'Instructions for matching files.'),
      requires: field('string[]', 'Other guards this entry depends on.'),
      excludeAgent: field('string', 'GitHub Copilot agent which skips these rules.'),
      onlyFor: ONLY_FOR,
    },
    description: 'Define rules for matching files.',
    body: ' {\n  ${1:api}: {\n    applyTo: ["${2:src/api/**}"]\n    content: """\n    ${3:Validate all input.}\n    """\n  }\n}',
  },
  params: {
    description: 'Declare configurable parameters.',
    body: ' {\n  ${1:verbose}: boolean = ${2:false}\n}',
  },
  skills: {
    entryFields: {
      description: field('string', 'What this skill does.'),
      content: field('string', 'Instructions for the skill.'),
      params: field('object', 'Template parameters.'),
      trigger: field('string', 'Phrase that triggers the skill.'),
      userInvocable: field('boolean', 'Allow direct invocation by the user.'),
      allowedTools: field('string[] | string', 'Tools the skill may use.'),
      disableModelInvocation: field('boolean', 'Prevent automatic invocation by the model.'),
      context: field('string', 'Fork or inherit the current context.'),
      agent: field('string', 'Agent that runs the skill.'),
      model: field('string', 'Model to use while the skill is active.'),
      requires: field('string[]', 'Other skills this skill depends on.'),
      inputs: field('object', 'Expected runtime inputs.'),
      outputs: field('object', 'Outputs produced by the skill.'),
      examples: field('object', 'Named examples of inputs and outputs.'),
      references: field('string[]', 'Paths to reference files.'),
      scripts: field('string[]', 'Paths to skill scripts.'),
      license: field('string', 'License for the skill.'),
      sealed: field('boolean | string[]', 'Protect all or selected properties from replacement.'),
      argumentHint: field('string', 'Hint for the arguments of the skill.'),
      compatibility: field('string', 'Environment the skill needs.'),
      metadata: field('object', 'Extra frontmatter values.'),
      onlyFor: ONLY_FOR,
    } satisfies Record<
      | Exclude<keyof SkillDefinition, 'composedFrom'>
      | 'model'
      | 'license'
      | 'sealed'
      | 'scripts'
      | 'argumentHint'
      | 'compatibility'
      | 'metadata'
      | 'onlyFor',
      EditorField
    >,
    description: 'Define reusable skills.',
    body: ' {\n  ${1:review}: {\n    description: "${2:Review code}"\n    content: """\n    ${3:Check for bugs.}\n    """\n  }\n}',
  },
  local: {
    description: 'Add private instructions which are not committed.',
    body: textBlock('My local setup.'),
  },
  agents: {
    entryFields: {
      description: field('string', 'When to invoke this agent.'),
      content: field('string', 'Additional system instructions.'),
      tools: field('string[] | string', 'Tools the agent may use.'),
      model: field('string', 'Model used by the agent.'),
      reasoningEffort: field('string', 'Reasoning level for this target.'),
      specModel: field('string', 'Model for planning mode.'),
      specReasoningEffort: field('string', 'Reasoning level for planning mode.'),
      disallowedTools: field('string[] | string', 'Tools denied to this agent.'),
      permissionMode: field('string', 'Policy for requesting permission.'),
      skills: SKILLS,
      mcpServers: field('string[] | object', 'Names of MCP servers, or their settings.'),
      sandboxMode: field('string', 'Sandbox policy for this target.'),
      nicknameCandidates: field('string[]', 'Possible display names for spawned agents.'),
      handoffs: field('object[]', 'Delegations to other agents.'),
      maxTurns: field('number', 'Maximum number of turns.'),
      memory: field('string', 'Scope of persistent memory.'),
      background: field('boolean', 'Run the agent in the background.'),
      isolation: field('string', 'Isolation mode for the agent.'),
      targets: TARGETS,
      onlyFor: ONLY_FOR,
    } satisfies Record<CanonicalAgentField | 'targets' | 'onlyFor', EditorField>,
    description: 'Define subagents.',
    body: ' {\n  ${1:reviewer}: {\n    description: "${2:Review changes}"\n    content: """\n    ${3:You review code.}\n    """\n  }\n}',
  },
  workflows: {
    entryFields: {
      description: field('string', 'Short description of the workflow.'),
      content: field('string', 'Workflow instructions.'),
    },
    description: 'Define workflows.',
    body: ' {\n  ${1:release}: {\n    description: "${2:Prepare a release}"\n    content: """\n    ${3:Run the tests.}\n    """\n  }\n}',
  },
  hooks: {
    entryFields: {
      event: field('string', 'Lifecycle event that triggers the hook.'),
      command: COMMAND,
      script: field('object', 'Repository script to run instead of a command.'),
      cwd: field('string', 'Project root or relative working directory.'),
      matcher: field('string', 'Pattern for matching tools.'),
      timeoutMs: TIMEOUT,
      statusMessage: field('string', 'Message displayed while the hook runs.'),
      continueOnFailure: field('boolean', 'Allow execution to continue if the hook fails.'),
      enabled: field('boolean', 'Enable this hook.'),
      targets: TARGETS,
      onlyFor: ONLY_FOR,
    },
    description: 'Run a command on a lifecycle event.',
    body: ' {\n  ${1:lint}: {\n    event: "${2:post-tool-use}"\n    matcher: "${3:Edit|Write}"\n    command: ["${4:pnpm}", "${5:lint}"]\n  }\n}',
  },
  mcpServers: {
    entryFields: {
      transport: field('string', 'Connection transport (stdio, http or sse).'),
      command: COMMAND,
      url: field('string', 'Server URL for HTTP or SSE.'),
      env: field('object', 'Environment variables for the server.'),
      headers: field('object', 'Request headers.'),
      enabled: field('boolean', 'Enable this server.'),
      enabledTools: field('string[]', 'Tools to allow.'),
      disabledTools: field('string[]', 'Tools to deny.'),
      timeoutMs: TIMEOUT,
      args: field('string[]', 'Further arguments of the command.'),
      cwd: field('string', 'Working directory of a stdio server (Codex only).'),
      disabled: field('boolean', 'Turn this server off.'),
      onlyFor: ONLY_FOR,
    },
    description: 'Configure MCP servers.',
    body: ' {\n  ${1:tools}: {\n    transport: "stdio"\n    command: ["${2:node}", "${3:./server.mjs}"]\n  }\n}',
  },
  plugins: {
    entryFields: {
      description: field('string', 'What the plugin provides.'),
      version: field('string', 'Semantic version of the plugin.'),
      skills: SKILLS,
      hooks: field('string[]', 'Hook IDs in the bundle.'),
      mcpServers: SERVERS,
      source: field('string', 'Where the plugin comes from.'),
      url: field('string', 'Address of a git or http source.'),
      references: field('string[]', 'Other plugins this one depends on.'),
    },
    description: 'Bundle skills, hooks and MCP servers.',
    body: ' {\n  ${1:my-plugin}: {\n    description: "${2:What it adds}"\n    version: "1.0.0"\n  }\n}',
  },
  prompts: {
    snippetVersion: getMinimumVersionForFeature(SYNTAX_FEATURES.PROMPT_DEFINITIONS)!,
    entryFields: {
      description: field('string', 'What the prompt does.'),
      system: field('string', 'System message.'),
      user: field('string', 'User message.'),
      compose: field('string[]', 'Blocks included in the system message.'),
      model: field('object', 'Model reference and sampling parameters.'),
      inputs: field('object', 'Typed inputs for runtime slots.'),
      output: field('object', 'Expected response fields.'),
      ...GOVERNANCE,
    },
    description: 'Define a prompt with typed inputs.',
    body: ' {\n  ${1:reply}: {\n    description: "${2:Answer a message}"\n    inputs: { ${3:message}: { type: "string" description: "${4:The message}" } }\n    user: "${5:Answer this:} {{input.${3:message}}}"\n  }\n}',
  },
  examples: {
    entryFields: {
      description: field('string', 'Label for this example.'),
      input: field('string', 'Input the assistant receives.'),
      output: field('string', 'Expected response.'),
    } satisfies Record<keyof ExampleDefinition, EditorField>,
    description: 'Provide example interactions.',
    body: ' {\n  ${1:greeting}: {\n    input: """\n    ${2:Hello}\n    """\n    output: """\n    ${3:Hi, how can I help?}\n    """\n  }\n}',
  },
};

function directive(
  name: string,
  definition: Definition,
  minimumVersion: string,
  anchor: string
): EditorDirective {
  const { body, snippetVersion = minimumVersion, description, fields, entryFields } = definition;
  return {
    name,
    description,
    snippet: `@${name}${body}`,
    minimumVersion,
    snippetVersion,
    reference: `https://getpromptscript.dev/reference/language/#${anchor}`,
    ...(fields && { fields }),
    ...(entryFields && { entryFields }),
  };
}

/** @internal Shared by editors. The order also determines the default suggestion. */
export const EDITOR_CATALOGUE: readonly EditorDirective[] = [
  ...Object.entries(CONTROLS).map(([name, control]) =>
    directive(name, control, control.minimumVersion ?? '1.0.0', control.anchor)
  ),
  ...BLOCK_TYPES.map((name) =>
    directive(name, BLOCKS[name], getMinimumVersionForBlock(name)!, name.toLowerCase())
  ),
];
