# loadConfig()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: loadConfig()

> **loadConfig**(`customPath?`, `files?`, `trace?`): `Promise`\<[`PromptScriptConfig`](https://getpromptscript.dev/api-reference/core/src/interfaces/PromptScriptConfig/index.md)\>

Defined in: [cli/src/config/loader.ts:93](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/config/loader.ts#L93)

Load the PromptScript configuration.
Follows `extends` chains, see loadConfigFile.

## Parameters

### customPath?

`string`

Optional custom config file path.

### files?

`string`[] = `[]`

Receives the absolute path of the config file and of every file its
`extends` chain reads, the config file first.

### trace?

`ConfigTrace` = `...`

Receives what the caller has to check or print, see ConfigTrace.

## Returns

`Promise`\<[`PromptScriptConfig`](https://getpromptscript.dev/api-reference/core/src/interfaces/PromptScriptConfig/index.md)\>

The parsed configuration.

## Throws

Error if no config file is found or parsing fails.