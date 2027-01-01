# CompileOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CompileOptions

Defined in: [cli/src/types.ts:60](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L60)

Options for the compile command.

## Properties

### all?

> `optional` **all?**: `boolean`

Defined in: [cli/src/types.ts:70](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L70)

Compile all configured targets

***

### allBuilds?

> `optional` **allBuilds?**: `boolean`

Defined in: [cli/src/types.ts:64](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L64)

Compile all named build profiles in deterministic key order

***

### build?

> `optional` **build?**: `string`

Defined in: [cli/src/types.ts:62](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L62)

Named build profile from config.builds

***

### check?

> `optional` **check?**: `boolean`

Defined in: [cli/src/types.ts:87](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L87)

Write nothing and exit 1 when generated files are out of date: files to
write or change, and stale generated files to remove.

***

### config?

> `optional` **config?**: `string`

Defined in: [cli/src/types.ts:93](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L93)

Path to custom config file

***

### cwd?

> `optional` **cwd?**: `string`

Defined in: [cli/src/types.ts:101](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L101)

Working directory (project root)

***

### dryRun?

> `optional` **dryRun?**: `boolean`

Defined in: [cli/src/types.ts:82](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L82)

Preview changes without writing files

***

### force?

> `optional` **force?**: `boolean`

Defined in: [cli/src/types.ts:95](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L95)

Force overwrite existing files without prompts

***

### format?

> `optional` **format?**: `string`

Defined in: [cli/src/types.ts:68](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L68)

Output format (github, claude, cursor) - alias for target

***

### ignoreHashes?

> `optional` **ignoreHashes?**: `boolean`

Defined in: [cli/src/types.ts:99](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L99)

Skip reference integrity hash verification

***

### migrateFactoryHooks?

> `optional` **migrateFactoryHooks?**: `boolean`

Defined in: [cli/src/types.ts:89](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L89)

Migrate unambiguous legacy Factory settings hooks during compilation

***

### output?

> `optional` **output?**: `string`

Defined in: [cli/src/types.ts:74](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L74)

Output directory

***

### registry?

> `optional` **registry?**: `string`

Defined in: [cli/src/types.ts:91](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L91)

Registry path or URL (overrides config)

***

### resources?

> `optional` **resources?**: `string`[]

Defined in: [cli/src/types.ts:80](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L80)

Compile only selected resource kinds (agents, skills, commands, mcp,
hooks, plugins, main). Omits unselected resources and, without `main`,
all root instruction files.

***

### strict?

> `optional` **strict?**: `boolean`

Defined in: [cli/src/types.ts:97](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L97)

Treat output path conflicts as errors

***

### target?

> `optional` **target?**: `string`

Defined in: [cli/src/types.ts:66](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L66)

Specific target to compile (github, claude, cursor)

***

### watch?

> `optional` **watch?**: `boolean`

Defined in: [cli/src/types.ts:72](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/types.ts#L72)

Watch mode for continuous compilation