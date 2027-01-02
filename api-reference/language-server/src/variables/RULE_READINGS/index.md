# RULE_READINGS

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Variable: RULE\_READINGS

> `const` **RULE\_READINGS**: `Readonly`\<`Record`\<`string`, [`RuleReading`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/RuleReading/index.md)\>\>

Defined in: [language-server/src/rules.ts:41](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/rules.ts#L41)

Every rule of the validator, and whether the editor can run it on one file.
A spec fails when the validator has a rule which is not here.