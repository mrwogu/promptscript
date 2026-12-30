# PromptScriptParser

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: PromptScriptParser

Defined in: [parser/src/grammar/parser.ts:53](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/parser/src/grammar/parser.ts#L53)

PromptScript CST Parser.

Parses tokenized input into a Concrete Syntax Tree (CST).
Uses Chevrotain's CstParser with error recovery enabled.

## Extends

- `CstParser`

## Constructors

### Constructor

> **new PromptScriptParser**(): `PromptScriptParser`

Defined in: [parser/src/grammar/parser.ts:61](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/parser/src/grammar/parser.ts#L61)

#### Returns

`PromptScriptParser`

#### Overrides

`CstParser.constructor`

## Properties

### program

> **program**: `ParserMethod`\<\[\], `CstNode`\>

Defined in: [parser/src/grammar/parser.ts:75](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/parser/src/grammar/parser.ts#L75)

program
  : metaBlock? (inheritDecl | useDecl | extendBlock | overrideBlock | block)*