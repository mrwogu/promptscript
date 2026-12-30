# TEXT_PARTS

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Variable: TEXT\_PARTS

> `const` **TEXT\_PARTS**: unique `symbol`

Defined in: [core/src/types/source.ts:5](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/source.ts#L5)

Key of the parts of a joined text. It is a symbol, so that no output which
prints a position can print the parts, while copies of a position keep them.