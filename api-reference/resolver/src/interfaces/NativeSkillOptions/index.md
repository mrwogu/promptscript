# NativeSkillOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: NativeSkillOptions

Defined in: [resolver/src/skills.ts:2322](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2322)

Options for native skill resolution.

## Properties

### composed?

> `optional` **composed?**: `boolean`

Defined in: [resolver/src/skills.ts:2370](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2370)

The file is composed with an inline `@use`, which takes one of its skills.

***

### deferParams?

> `optional` **deferParams?**: `boolean`

Defined in: [resolver/src/skills.ts:2358](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2358)

A file which uses this one can still give skill arguments.

***

### deferSealErrors?

> `optional` **deferSealErrors?**: `boolean`

Defined in: [resolver/src/skills.ts:2362](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2362)

The entry file reads the same SKILL.md files again, so it reports one which changes a seal.

***

### deferTemplates?

> `optional` **deferTemplates?**: `boolean`

Defined in: [resolver/src/skills.ts:2360](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2360)

The arguments of a `@use` or `@inherit` can still fill a `{{template}}`.

***

### deferWarnings?

> `optional` **deferWarnings?**: `boolean`

Defined in: [resolver/src/skills.ts:2368](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2368)

A file which uses this one reads its skills again, so that one warns about replaced values.

***

### discoverUndeclared?

> `optional` **discoverUndeclared?**: `boolean`

Defined in: [resolver/src/skills.ts:2351](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2351)

Add skills found in the skills directories that the file does not
declare. Defaults to true. The resolver turns it off for imported files,
so each found skill is added once, by the entry file, and two fragments
with `@skills` do not both carry it.

***

### isCopyOfSource?

> `optional` **isCopyOfSource?**: (`skillMdPath`, `content`) => `boolean`

Defined in: [resolver/src/skills.ts:2375](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2375)

Whether a SKILL.md in the universal directory is a copy that was generated
from another SKILL.md. It is read only when no other source has the skill.

#### Parameters

##### skillMdPath

`string`

##### content

`string`

#### Returns

`boolean`

***

### isGeneratedCopy?

> `optional` **isGeneratedCopy?**: (`skillMdPath`, `content`) => `boolean`

Defined in: [resolver/src/skills.ts:2356](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2356)

Whether a SKILL.md is a generated copy that carries no marker, for example
one a generated files manifest lists. Such a file is never a source.

#### Parameters

##### skillMdPath

`string`

##### content

`string`

#### Returns

`boolean`

***

### isReadAgain?

> `optional` **isReadAgain?**: `boolean`

Defined in: [resolver/src/skills.ts:2364](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2364)

Another file imports this one, and reads the SKILL.md files of the project again.

***

### isUneditedCopy?

> `optional` **isUneditedCopy?**: (`skillMdPath`, `content`) => `boolean`

Defined in: [resolver/src/skills.ts:2380](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2380)

Whether nobody changed the files of such a copy since they were generated. It goes with its
source then, so it is read only for a skill which a file declares.

#### Parameters

##### skillMdPath

`string`

##### content

`string`

#### Returns

`boolean`

***

### logger?

> `optional` **logger?**: [`Logger`](https://getpromptscript.dev/api-reference/core/src/interfaces/Logger/index.md)

Defined in: [resolver/src/skills.ts:2344](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2344)

Logger for reporting skipped files and resolution decisions.

***

### onInlineSkill?

> `optional` **onInlineSkill?**: (`skillName`) => `void`

Defined in: [resolver/src/skills.ts:2387](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2387)

Called with each skill whose content is written in a `.prs` file.

#### Parameters

##### skillName

`string`

#### Returns

`void`

***

### onSkillSource?

> `optional` **onSkillSource?**: (`skillMdPath`, `skillName`, `takesAppendedText?`) => `void`

Defined in: [resolver/src/skills.ts:2385](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2385)

Called with each SKILL.md that is read as the source of a skill. `takesAppendedText` tells
that an `@extend` appended a text which goes after the body of the file.

#### Parameters

##### skillMdPath

`string`

##### skillName

`string`

##### takesAppendedText?

`boolean`

#### Returns

`void`

***

### owners?

> `optional` **owners?**: `SkillOwners`

Defined in: [resolver/src/skills.ts:2366](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2366)

Tells whether the project or someone else seals a skill.

***

### projectRoot?

> `optional` **projectRoot?**: `string`

Defined in: [resolver/src/skills.ts:2340](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2340)

Project root the universal directory sits in. Without it the root is
guessed as the parent of `localPath`, which only holds while `localPath`
is the `.promptscript` directory.

***

### registryProjectRoot?

> `optional` **registryProjectRoot?**: `string`

Defined in: [resolver/src/skills.ts:2342](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2342)

Project root for the rules of the registry folder.

***

### universalDir?

> `optional` **universalDir?**: `string`

Defined in: [resolver/src/skills.ts:2334](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skills.ts#L2334)

Path to the universal directory for auto-discovering skills and commands.
When set, skills are discovered from `<universalDir>/skills/` and commands from `<universalDir>/commands/`.
Defaults to undefined (disabled). Typically set to `.agents`.