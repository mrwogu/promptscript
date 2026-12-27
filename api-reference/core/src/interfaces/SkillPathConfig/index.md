# SkillPathConfig

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: SkillPathConfig

Defined in: [core/src/target-catalog.ts:42](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/target-catalog.ts#L42)

Skill path configuration for a target.
- `basePath`: Directory where skill files are written (e.g. '.claude/skills')
- `fileName`: Skill file name (e.g. 'SKILL.md' or 'skill.md')
- Both are null when the target does not support skills.

## Properties

### basePath

> **basePath**: `string` \| `null`

Defined in: [core/src/target-catalog.ts:43](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/target-catalog.ts#L43)

***

### fileName

> **fileName**: `string` \| `null`

Defined in: [core/src/target-catalog.ts:44](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/target-catalog.ts#L44)