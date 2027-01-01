# Logger

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: Logger

Defined in: [core/src/logger.ts:21](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/logger.ts#L21)

Logger interface for verbose/debug output during compilation.

Components in the PromptScript pipeline accept an optional Logger
to report their progress. The CLI creates a logger that outputs
to the console based on --verbose and --debug flags.

## Example

```typescript
const logger: Logger = {
  verbose: (msg) => console.log(`[verbose] ${msg}`),
  debug: (msg) => console.log(`[debug] ${msg}`),
  warn: (msg) => console.warn(`[warn] ${msg}`),
};

const compiler = new Compiler({ logger });
```

## Methods

### debug()

> **debug**(`message`): `void`

Defined in: [core/src/logger.ts:32](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/logger.ts#L32)

Log debug message.
Shown only with --debug flag.

#### Parameters

##### message

`string`

#### Returns

`void`

***

### verbose()

> **verbose**(`message`): `void`

Defined in: [core/src/logger.ts:26](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/logger.ts#L26)

Log verbose message.
Shown with --verbose and --debug flags.

#### Parameters

##### message

`string`

#### Returns

`void`

***

### warn()

> **warn**(`message`): `void`

Defined in: [core/src/logger.ts:37](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/logger.ts#L37)

Log warning message. Always shown regardless of verbosity flags.

#### Parameters

##### message

`string`

#### Returns

`void`

***

### warnAt()?

> `optional` **warnAt**(`message`, `location`): `void`

Defined in: [core/src/logger.ts:43](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/logger.ts#L43)

Log a warning about a place in a file, instead of `warn`. The message is the same one. A
logger without this method gets the warning by `warn`.

#### Parameters

##### message

`string`

##### location

[`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

#### Returns

`void`