# ModularEmitOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ModularEmitOptions

Defined in: [importer/src/emitter.ts:253](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/emitter.ts#L253)

## Extends

- [`EmitOptions`](https://getpromptscript.dev/api-reference/importer/src/interfaces/EmitOptions/index.md)

## Extended by

- [`MultiImportOptions`](https://getpromptscript.dev/api-reference/importer/src/interfaces/MultiImportOptions/index.md)

## Properties

### blockFor?

> `optional` **blockFor?**: `Readonly`\<`Record`\<`string`, `string`\>\>

Defined in: [importer/src/emitter.ts:256](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/emitter.ts#L256)

Another block for the text of a block, when the project has that one in another shape

***

### projectName

> **projectName**: `string`

Defined in: [importer/src/emitter.ts:8](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/emitter.ts#L8)

#### Inherited from

[`EmitOptions`](https://getpromptscript.dev/api-reference/importer/src/interfaces/EmitOptions/index.md).[`projectName`](https://getpromptscript.dev/api-reference/importer/src/interfaces/EmitOptions/index.md#projectname)

***

### syntaxVersion?

> `optional` **syntaxVersion?**: `string`

Defined in: [importer/src/emitter.ts:254](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/emitter.ts#L254)

***

### takenGuards?

> `optional` **takenGuards?**: readonly `string`[]

Defined in: [importer/src/emitter.ts:258](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/emitter.ts#L258)

Names of the `@guards` entries which the project already has