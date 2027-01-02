# FilledText

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: FilledText

Defined in: [core/src/filled-text.ts:14](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/filled-text.ts#L14)

Counts what the parameters of templates and skills put into texts. One resolution has one
counter, so many small files can not make a text without an end.

## Constructors

### Constructor

> **new FilledText**(`limit?`): `FilledText`

Defined in: [core/src/filled-text.ts:17](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/filled-text.ts#L17)

#### Parameters

##### limit?

`number` = `MAX_FILLED_TEXT`

#### Returns

`FilledText`

## Accessors

### isExceeded

#### Get Signature

> **get** **isExceeded**(): `boolean`

Defined in: [core/src/filled-text.ts:20](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/filled-text.ts#L20)

Whether the limit was reached. A result from then on is only for this resolution.

##### Returns

`boolean`

## Methods

### add()

> **add**(`value`, `name`, `file`, `location?`): `void`

Defined in: [core/src/filled-text.ts:29](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/filled-text.ts#L29)

Count a value before it is put into a text or takes the place of its parameter.

#### Parameters

##### value

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)

##### name

`string`

##### file

`string`

##### location?

[`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

#### Returns

`void`

#### Throws

ResolveError when the parameters fill too much