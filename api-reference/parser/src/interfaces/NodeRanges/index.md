# NodeRanges

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: NodeRanges

Defined in: [parser/src/ranges.ts:15](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L15)

The places of a node and of its parts. Parts which the source does not have are left out.

## Properties

### alias?

> `readonly` `optional` **alias?**: [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

Defined in: [parser/src/ranges.ts:23](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L23)

The alias behind `as`.

***

### body?

> `readonly` `optional` **body?**: [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

Defined in: [parser/src/ranges.ts:29](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L29)

The body of a block with its braces.

***

### defaultValue?

> `readonly` `optional` **defaultValue?**: [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

Defined in: [parser/src/ranges.ts:27](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L27)

Default behind `=`.

***

### full

> `readonly` **full**: [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

Defined in: [parser/src/ranges.ts:17](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L17)

The whole node, with its quotes or brackets.

***

### name?

> `readonly` `optional` **name?**: [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

Defined in: [parser/src/ranges.ts:19](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L19)

Name of a block, field, argument or parameter, or the target of `@extend` and `@override`.

***

### path?

> `readonly` `optional` **path?**: [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

Defined in: [parser/src/ranges.ts:21](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L21)

The path of `@inherit` and `@use`.

***

### value?

> `readonly` `optional` **value?**: [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

Defined in: [parser/src/ranges.ts:25](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L25)

Value of a field, argument or list item, type of a parameter, title of `@header`.