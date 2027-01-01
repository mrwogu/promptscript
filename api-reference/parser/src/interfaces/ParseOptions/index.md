# ParseOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ParseOptions

Defined in: [parser/src/parse.ts:25](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/parse.ts#L25)

Options for parsing PromptScript source code.

## Properties

### envProvider?

> `optional` **envProvider?**: [`EnvProvider`](https://getpromptscript.dev/api-reference/parser/src/type-aliases/EnvProvider/index.md)

Defined in: [parser/src/parse.ts:51](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/parse.ts#L51)

Custom environment provider function for variable interpolation.
When provided, this function is used to look up environment variable values
instead of the default process.env lookup.
Only used when interpolateEnv is true.

***

### filename?

> `optional` **filename?**: `string`

Defined in: [parser/src/parse.ts:27](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/parse.ts#L27)

Filename for error reporting. Defaults to '<unknown>'.

***

### interpolateEnv?

> `optional` **interpolateEnv?**: `boolean`

Defined in: [parser/src/parse.ts:44](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/parse.ts#L44)

Enable environment variable interpolation. Defaults to false.
When true, ${VAR} and ${VAR:-default} syntax will be replaced with
actual environment variable values.

***

### recovery?

> `optional` **recovery?**: `boolean`

Defined in: [parser/src/parse.ts:38](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/parse.ts#L38)

Enable recovery mode for partial parsing. Alias for `tolerant`.
When true, the parser will attempt to continue after errors.

***

### tolerant?

> `optional` **tolerant?**: `boolean`

Defined in: [parser/src/parse.ts:33](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/parse.ts#L33)

Return an AST also for a broken source, next to its errors. Defaults to false.
Such an AST misses parts of the source, so check `errors` before it is compiled.
Alias: `recovery`