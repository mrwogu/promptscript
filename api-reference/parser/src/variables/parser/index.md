# parser (deprecated)

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# ~~Variable: parser~~

> `const` **parser**: [`PromptScriptParser`](https://getpromptscript.dev/api-reference/parser/src/classes/PromptScriptParser/index.md)

Defined in: [parser/src/grammar/parser.ts:629](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/grammar/parser.ts#L629)

Legacy parser instance kept for direct consumers of the parser API.

Parse helpers use pooled instances so request state never leaks between calls.

## Deprecated

Shared instance: Chevrotain stores input, errors, and rule stacks
on the parser, so concurrent or reentrant use cross-contaminates results. Call
[createParser](https://getpromptscript.dev/api-reference/parser/src/functions/createParser/index.md) to obtain an instance scoped to one parse request.