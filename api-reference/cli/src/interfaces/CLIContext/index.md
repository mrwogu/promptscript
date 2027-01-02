# CLIContext

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CLIContext

Defined in: [cli/src/output/console.ts:21](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/output/console.ts#L21)

Global CLI context for sharing state across commands.

## Properties

### colors

> **colors**: `boolean`

Defined in: [cli/src/output/console.ts:25](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/output/console.ts#L25)

Whether colors are enabled

***

### logLevel

> **logLevel**: [`LogLevel`](https://getpromptscript.dev/api-reference/cli/src/enumerations/LogLevel/index.md)

Defined in: [cli/src/output/console.ts:23](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/output/console.ts#L23)

Current log level

***

### outputStream

> **outputStream**: `"stdout"` \| `"stderr"`

Defined in: [cli/src/output/console.ts:27](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/output/console.ts#L27)

Stream for human-readable command output