# FormattedTarget

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: FormattedTarget

Defined in: [formatters/src/only-for-warnings.ts:16](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/only-for-warnings.ts#L16)

A target of the project, with the options which it is formatted with.

## Properties

### create?

> `optional` **create?**: () => [`Formatter`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/Formatter/index.md)

Defined in: [formatters/src/only-for-warnings.ts:26](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/only-for-warnings.ts#L26)

Makes another formatter like `formatter`. The check formats the program again with it, also
with entries which are not for the target. `formatter` may keep what it reads, so it never
gets such an entry.

#### Returns

[`Formatter`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/Formatter/index.md)

***

### formatter

> **formatter**: [`Formatter`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/Formatter/index.md)

Defined in: [formatters/src/only-for-warnings.ts:17](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/only-for-warnings.ts#L17)

***

### options?

> `optional` **options?**: [`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

Defined in: [formatters/src/only-for-warnings.ts:18](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/only-for-warnings.ts#L18)

***

### output?

> `optional` **output?**: [`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md)

Defined in: [formatters/src/only-for-warnings.ts:20](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/only-for-warnings.ts#L20)

What the target writes. Not set for a target which is not part of this compile.