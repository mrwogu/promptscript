# skillReferenceSources()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: skillReferenceSources()

> **skillReferenceSources**(`skill`, `blockFile`, `reference?`): `string`[]

Defined in: [core/src/skill-references.ts:18](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/skill-references.ts#L18)

Files a skill's `references` paths can be relative to, best first: the file
that defines the skill, then the file of the `@skills` block. The block alone
is not enough: it can hold skills of several files, and for a skill folder
import it is located at the folder. A path that `@extend` added is relative
to the file of that `@extend` only. A skill that was merged by name or replaced
with `@override` records the files of each path.

## Parameters

### skill

`object`

Skill properties

### blockFile

`string`

File of the `@skills` block

### reference?

`string`

The path that is looked up

## Returns

`string`[]

Source files without duplicates