# unicodeSecurity

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Variable: unicodeSecurity

> `const` **unicodeSecurity**: [`ValidationRule`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationRule/index.md)

Defined in: [validator/src/rules/unicode-security.ts:274](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/validator/src/rules/unicode-security.ts#L274)

PS014: Detect Unicode-based security attacks.

This rule identifies potentially malicious use of Unicode features that
can hide or disguise content:

1. Bidirectional override characters (RTL/LTR overrides) and directional marks
2. Zero-width characters that can break pattern matching
3. Invisible Unicode tag characters (U+E0000-U+E007F)
4. Homograph attacks (Cyrillic/Greek characters mixed with Latin)
5. Excessive combining characters (Zalgo text)

Note: Plain multilingual text (Arabic, Hebrew, Russian, etc.) is not flagged.
Arabic or Hebrew text with directional marks (LRM, RLM, ALM) is flagged.