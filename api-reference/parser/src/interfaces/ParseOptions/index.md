# ParseOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ParseOptions

Defined in: [parser/src/parse.ts:23](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L23)

Options for parsing PromptScript source code.

## Properties

### envProvider?

> `optional` **envProvider?**: [`EnvProvider`](https://getpromptscript.dev/api-reference/parser/src/type-aliases/EnvProvider/index.md)

Defined in: [parser/src/parse.ts:48](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L48)

Custom environment provider function for variable interpolation.
When provided, this function is used to look up environment variable values
instead of the default process.env lookup.
Only used when interpolateEnv is true.

***

### filename?

> `optional` **filename?**: `string`

Defined in: [parser/src/parse.ts:25](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L25)

Filename for error reporting. Defaults to '<unknown>'.

***

### interpolateEnv?

> `optional` **interpolateEnv?**: `boolean`

Defined in: [parser/src/parse.ts:41](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L41)

Enable environment variable interpolation. Defaults to false.
When true, ${VAR} and ${VAR:-default} syntax will be replaced with
actual environment variable values.

***

### recovery?

> `optional` **recovery?**: `boolean`

Defined in: [parser/src/parse.ts:35](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L35)

Enable recovery mode for partial parsing. Alias for `tolerant`.
When true, the parser will attempt to continue after errors.

***

### tolerant?

> `optional` **tolerant?**: `boolean`

Defined in: [parser/src/parse.ts:30](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L30)

Continue parsing even when errors are encountered. Defaults to false.
Alias: `recovery`