# MultiImportOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: MultiImportOptions

Defined in: [importer/src/multi-importer.ts:8](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L8)

## Extends

- [`ModularEmitOptions`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ModularEmitOptions/index.md)

## Properties

### blockFor?

> `optional` **blockFor?**: `Readonly`\<`Record`\<`string`, `string`\>\>

Defined in: [importer/src/emitter.ts:256](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/emitter.ts#L256)

Another block for the text of a block, when the project has that one in another shape

#### Inherited from

[`ModularEmitOptions`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ModularEmitOptions/index.md).[`blockFor`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ModularEmitOptions/index.md#blockfor)

***

### onlyFor?

> `optional` **onlyFor?**: `Readonly`\<`Record`\<`string`, readonly `string`[]\>\>

Defined in: [importer/src/multi-importer.ts:10](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L10)

The only targets which get a rule file of rulesync, by its path. The others go to all.

***

### projectName

> **projectName**: `string`

Defined in: [importer/src/emitter.ts:8](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/emitter.ts#L8)

#### Inherited from

[`ModularEmitOptions`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ModularEmitOptions/index.md).[`projectName`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ModularEmitOptions/index.md#projectname)

***

### syntaxVersion?

> `optional` **syntaxVersion?**: `string`

Defined in: [importer/src/emitter.ts:254](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/emitter.ts#L254)

#### Inherited from

[`ModularEmitOptions`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ModularEmitOptions/index.md).[`syntaxVersion`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ModularEmitOptions/index.md#syntaxversion)

***

### takenGuards?

> `optional` **takenGuards?**: readonly `string`[]

Defined in: [importer/src/emitter.ts:258](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/emitter.ts#L258)

Names of the `@guards` entries which the project already has

#### Inherited from

[`ModularEmitOptions`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ModularEmitOptions/index.md).[`takenGuards`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ModularEmitOptions/index.md#takenguards)