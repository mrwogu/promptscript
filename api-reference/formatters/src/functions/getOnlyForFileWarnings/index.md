# getOnlyForFileWarnings()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: getOnlyForFileWarnings()

> **getOnlyForFileWarnings**(`program`, `targets`, `plan`): [`FormatterWarning`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterWarning/index.md)[]

Defined in: [formatters/src/only-for-warnings.ts:154](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/only-for-warnings.ts#L154)

Warn when a file which several targets use does not agree with an `onlyFor` list: a named
target loses the entry, or a target which is left out reads it. One target writes such a file.

## Parameters

### program

[`ProgramInput`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProgramInput/index.md)

The resolved program, before any target filter

### targets

readonly [`FormattedTarget`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormattedTarget/index.md)[]

All targets of the project, also the ones which this compile leaves out

### plan

[`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md)

The files which are written

## Returns

[`FormatterWarning`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterWarning/index.md)[]