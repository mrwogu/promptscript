# TargetConfig

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: TargetConfig

Defined in: [compiler/src/types.ts:132](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L132)

Configuration for a single target.

## Properties

### convention?

> `optional` **convention?**: `string`

Defined in: [compiler/src/types.ts:138](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L138)

Output convention ('xml', 'markdown', or custom name)

***

### enabled?

> `optional` **enabled?**: `boolean`

Defined in: [compiler/src/types.ts:134](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L134)

Whether this target is enabled

***

### excludeAgents?

> `optional` **excludeAgents?**: `string`[]

Defined in: [compiler/src/types.ts:169](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L169)

Agent names never emitted for this target.

***

### guardsAsSkills?

> `optional` **guardsAsSkills?**: `boolean`

Defined in: [compiler/src/types.ts:154](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L154)

Generate skills from

#### Guards

named entries (Factory).

#### Default

```ts
true
```

***

### guardsSkillsListing?

> `optional` **guardsSkillsListing?**: `boolean`

Defined in: [compiler/src/types.ts:157](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L157)

List generated guard skills in main output file (Factory).

#### Default

```ts
true
```

***

### includeAgents?

> `optional` **includeAgents?**: `boolean` \| `string`[]

Defined in: [compiler/src/types.ts:166](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L166)

Controls which agents are emitted for this target.

***

### includeSkills?

> `optional` **includeSkills?**: `boolean` \| `string`[]

Defined in: [compiler/src/types.ts:163](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L163)

Controls which skills are emitted for this target.

***

### output?

> `optional` **output?**: `string`

Defined in: [compiler/src/types.ts:136](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L136)

Custom output path

***

### rulesMode?

> `optional` **rulesMode?**: [`FactoryRulesMode`](https://getpromptscript.dev/api-reference/core/src/type-aliases/FactoryRulesMode/index.md)

Defined in: [compiler/src/types.ts:151](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L151)

Factory always-on rules output mode.
Split mode requires Factory's `multifile` or `full` version.

#### Default

```ts
'monolith'
```

***

### skillBaseDir?

> `optional` **skillBaseDir?**: `string`

Defined in: [compiler/src/types.ts:160](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L160)

Custom base directory for generated skill files.

***

### version?

> `optional` **version?**: `string`

Defined in: [compiler/src/types.ts:144](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L144)

Target version or format variant.
Use 'legacy' for deprecated formats.

#### Example

```ts
'legacy' | '1.0' | '2.0'
```