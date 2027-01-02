# DiffOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: DiffOptions

Defined in: [cli/src/types.ts:153](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L153)

Options for the diff command.

## Properties

### all?

> `optional` **all?**: `boolean`

Defined in: [cli/src/types.ts:161](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L161)

Show diff for all targets at once

***

### build?

> `optional` **build?**: `string`

Defined in: [cli/src/types.ts:155](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L155)

Named build profile from config.builds

***

### check?

> `optional` **check?**: `boolean`

Defined in: [cli/src/types.ts:165](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L165)

Exit with code 1 when a generated file is out of date

***

### color?

> `optional` **color?**: `boolean`

Defined in: [cli/src/types.ts:171](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L171)

Force colored output

***

### format?

> `optional` **format?**: `"text"` \| `"json"`

Defined in: [cli/src/types.ts:159](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L159)

Output format

***

### full?

> `optional` **full?**: `boolean`

Defined in: [cli/src/types.ts:163](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L163)

Show full diff without truncation

***

### includeContent?

> `optional` **includeContent?**: `boolean`

Defined in: [cli/src/types.ts:167](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L167)

Include canonical output content in JSON reports

***

### pager?

> `optional` **pager?**: `boolean`

Defined in: [cli/src/types.ts:169](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L169)

False with --no-pager (like git --no-pager)

***

### target?

> `optional` **target?**: `string`

Defined in: [cli/src/types.ts:157](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L157)

Specific target to diff