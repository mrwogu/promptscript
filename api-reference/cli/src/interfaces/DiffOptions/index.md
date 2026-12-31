# DiffOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: DiffOptions

Defined in: [cli/src/types.ts:151](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L151)

Options for the diff command.

## Properties

### all?

> `optional` **all?**: `boolean`

Defined in: [cli/src/types.ts:159](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L159)

Show diff for all targets at once

***

### build?

> `optional` **build?**: `string`

Defined in: [cli/src/types.ts:153](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L153)

Named build profile from config.builds

***

### check?

> `optional` **check?**: `boolean`

Defined in: [cli/src/types.ts:163](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L163)

Exit with code 1 when a generated file is out of date

***

### color?

> `optional` **color?**: `boolean`

Defined in: [cli/src/types.ts:169](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L169)

Force colored output

***

### format?

> `optional` **format?**: `"text"` \| `"json"`

Defined in: [cli/src/types.ts:157](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L157)

Output format

***

### full?

> `optional` **full?**: `boolean`

Defined in: [cli/src/types.ts:161](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L161)

Show full diff without truncation

***

### includeContent?

> `optional` **includeContent?**: `boolean`

Defined in: [cli/src/types.ts:165](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L165)

Include canonical output content in JSON reports

***

### pager?

> `optional` **pager?**: `boolean`

Defined in: [cli/src/types.ts:167](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L167)

False with --no-pager (like git --no-pager)

***

### target?

> `optional` **target?**: `string`

Defined in: [cli/src/types.ts:155](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/cli/src/types.ts#L155)

Specific target to diff