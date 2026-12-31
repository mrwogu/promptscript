# isToolSettingsTable()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: isToolSettingsTable()

> **isToolSettingsTable**(`value`): `boolean`

Defined in: [core/src/mcp-server.ts:28](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/mcp-server.ts#L28)

Whether `tools` holds the per-tool settings table of Codex, which is no allow
list: an object with the settings of one tool under each name. Another key,
such as `enabled`, is meant as a limit which no target would keep.

## Parameters

### value

`unknown`

## Returns

`boolean`