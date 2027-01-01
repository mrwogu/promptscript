# ModelSet

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ModelSet

Defined in: [core/src/model-catalog.ts:469](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/model-catalog.ts#L469)

Model set from `models.supported`, resolved against a catalog.

## Properties

### floatingAliases

> `readonly` **floatingAliases**: `ReadonlySet`\<`string`\>

Defined in: [core/src/model-catalog.ts:473](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/model-catalog.ts#L473)

Floating aliases in the set

***

### profileIds

> `readonly` **profileIds**: `ReadonlySet`\<`string`\>

Defined in: [core/src/model-catalog.ts:471](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/model-catalog.ts#L471)

Profile ids in the set, including the releases behind floating aliases

***

### unknown

> `readonly` **unknown**: readonly `string`[]

Defined in: [core/src/model-catalog.ts:475](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/model-catalog.ts#L475)

Entries that match no catalog model