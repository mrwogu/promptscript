# NativeSkillOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: NativeSkillOptions

Defined in: [resolver/src/skills.ts:2286](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2286)

Options for native skill resolution.

## Properties

### composed?

> `optional` **composed?**: `boolean`

Defined in: [resolver/src/skills.ts:2328](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2328)

The file is composed with an inline `@use`, which takes one of its skills.

***

### deferParams?

> `optional` **deferParams?**: `boolean`

Defined in: [resolver/src/skills.ts:2316](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2316)

A file which uses this one can still give skill arguments.

***

### deferSealErrors?

> `optional` **deferSealErrors?**: `boolean`

Defined in: [resolver/src/skills.ts:2320](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2320)

The entry file reads the same SKILL.md files again, so it reports one which changes a seal.

***

### deferTemplates?

> `optional` **deferTemplates?**: `boolean`

Defined in: [resolver/src/skills.ts:2318](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2318)

The arguments of a `@use` or `@inherit` can still fill a `{{template}}`.

***

### deferWarnings?

> `optional` **deferWarnings?**: `boolean`

Defined in: [resolver/src/skills.ts:2326](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2326)

A file which uses this one reads its skills again, so that one warns about replaced values.

***

### discoverUndeclared?

> `optional` **discoverUndeclared?**: `boolean`

Defined in: [resolver/src/skills.ts:2309](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2309)

Add skills found in the skills directories that the file does not
declare. Defaults to true. The resolver turns it off for imported files,
so each found skill is added once, by the entry file, and two fragments
with `@skills` do not both carry it.

***

### isCopyOfSource?

> `optional` **isCopyOfSource?**: (`skillMdPath`, `content`) => `boolean`

Defined in: [resolver/src/skills.ts:2333](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2333)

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

Defined in: [resolver/src/skills.ts:2314](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2314)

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

Defined in: [resolver/src/skills.ts:2322](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2322)

Another file imports this one, and reads the SKILL.md files of the project again.

***

### logger?

> `optional` **logger?**: [`Logger`](https://getpromptscript.dev/api-reference/core/src/interfaces/Logger/index.md)

Defined in: [resolver/src/skills.ts:2302](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2302)

Logger for reporting skipped files and resolution decisions.

***

### onInlineSkill?

> `optional` **onInlineSkill?**: (`skillName`) => `void`

Defined in: [resolver/src/skills.ts:2340](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2340)

Called with each skill whose content is written in a `.prs` file.

#### Parameters

##### skillName

`string`

#### Returns

`void`

***

### onSkillSource?

> `optional` **onSkillSource?**: (`skillMdPath`, `skillName`, `takesAppendedText?`) => `void`

Defined in: [resolver/src/skills.ts:2338](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2338)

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

Defined in: [resolver/src/skills.ts:2324](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2324)

Tells whether the project or someone else seals a skill.

***

### projectRoot?

> `optional` **projectRoot?**: `string`

Defined in: [resolver/src/skills.ts:2298](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2298)

Project root the universal directory sits in. Without it the root is
guessed as the parent of `localPath`, which only holds while `localPath`
is the `.promptscript` directory.

***

### registryProjectRoot?

> `optional` **registryProjectRoot?**: `string`

Defined in: [resolver/src/skills.ts:2300](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2300)

Project root for the rules of the registry folder.

***

### universalDir?

> `optional` **universalDir?**: `string`

Defined in: [resolver/src/skills.ts:2292](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/skills.ts#L2292)

Path to the universal directory for auto-discovering skills and commands.
When set, skills are discovered from `<universalDir>/skills/` and commands from `<universalDir>/commands/`.
Defaults to undefined (disabled). Typically set to `.agents`.