# ImportOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ImportOptions

Defined in: [importer/src/importer.ts:9](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/importer.ts#L9)

## Properties

### dryRun?

> `optional` **dryRun?**: `boolean`

Defined in: [importer/src/importer.ts:11](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/importer.ts#L11)

***

### format?

> `optional` **format?**: [`DetectedFormat`](https://getpromptscript.dev/api-reference/importer/src/type-aliases/DetectedFormat/index.md)

Defined in: [importer/src/importer.ts:10](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/importer.ts#L10)

***

### onlyFor?

> `optional` **onlyFor?**: readonly `string`[]

Defined in: [importer/src/importer.ts:14](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/importer.ts#L14)

The only targets which get the file. Only a rule file of rulesync can have such a list.

***

### outputDir?

> `optional` **outputDir?**: `string`

Defined in: [importer/src/importer.ts:12](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/importer.ts#L12)