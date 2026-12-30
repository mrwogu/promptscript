# programKey()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: programKey()

> **programKey**(`program`): `string`

Defined in: [parser/src/program-key.ts:52](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/parser/src/program-key.ts#L52)

The program as JSON without source positions, to tell whether two sources mean
the same. Syntax feature usages are reduced to the set of feature names: a
rewrite may change how often a feature occurs, but not which ones. The long
text fence is left out, because it is only spelling and the printer drops it
from text that fits in `"""`.

## Parameters

### program

`unknown`

Parsed program

## Returns

`string`

A string that is equal for programs with the same meaning