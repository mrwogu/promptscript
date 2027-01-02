# PATH_TOKEN_NAMES

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Variable: PATH\_TOKEN\_NAMES

> `const` **PATH\_TOKEN\_NAMES**: readonly \[`"dotDir"`, `"skillsDir"`, `"skillDir"`\]

Defined in: [core/src/utils/path-tokens.ts:9](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/utils/path-tokens.ts#L9)

Names of the target path tokens, written as `{{prs.<name>}}`.

- `dotDir`: the target's dot directory, for example `.claude` or `.factory`
- `skillsDir`: the target's skills directory, for example `.claude/skills`
- `skillDir`: the directory of the skill the text belongs to,
  for example `.claude/skills/review`