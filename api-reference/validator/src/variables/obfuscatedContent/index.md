# obfuscatedContent

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Variable: obfuscatedContent

> `const` **obfuscatedContent**: [`ValidationRule`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationRule/index.md)

Defined in: [validator/src/rules/obfuscated-content.ts:1400](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/rules/obfuscated-content.ts#L1400)

PS012: Detect obfuscated content that may hide malicious instructions.

This rule implements a Sanitization Pipeline that:
1. Detects multiple encoding formats (Base64, hex, unicode, URL, HTML entities, binary, ROT13)
2. Decodes the content
3. Checks for security patterns in the decoded content

This approach prevents bypass attacks where malicious content is encoded
to evade signature-based detection.