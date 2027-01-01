# FileFacts

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: FileFacts

Defined in: [language-server/src/rules.ts:2](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/rules.ts#L2)

What the diagnostics of one file know about the file.

## Properties

### hasMeta

> **hasMeta**: `boolean`

Defined in: [language-server/src/rules.ts:6](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/rules.ts#L6)

***

### imports

> **imports**: `boolean`

Defined in: [language-server/src/rules.ts:4](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/rules.ts#L4)

The file has `@inherit`, `@use` or `@extend`, so a part of it can come from another file.

***

### inherits

> **inherits**: `boolean`

Defined in: [language-server/src/rules.ts:5](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/rules.ts#L5)

***

### isProjectFile

> **isProjectFile**: `boolean`

Defined in: [language-server/src/rules.ts:10](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/rules.ts#L10)

The file has the name of the default entry file.

***

### params

> **params**: `ReadonlySet`\<`string`\>

Defined in: [language-server/src/rules.ts:8](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/rules.ts#L8)

Names which `params` of `@meta` binds.