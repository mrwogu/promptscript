# parseForEditor()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: parseForEditor()

> **parseForEditor**(`source`, `__namedParameters?`): [`EditorParseResult`](https://getpromptscript.dev/api-reference/parser/src/interfaces/EditorParseResult/index.md)

Defined in: [parser/src/editor.ts:180](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/editor.ts#L180)

Parse the text of an open file. It never throws, reads no files and always returns an AST.

While the source is broken, an import is only given when everything in front of it is valid and
has no text or string of several lines. Blocks can be wrong then: a word of a text can be read as
one when quotes are missing.

All ranges are 0-based offsets in UTF-16 code units and index `source` as it is given, so a
byte order mark and both characters of a CRLF count. The `line` and `column` of a `loc` are
1-based, and a byte order mark has no column.

## Parameters

### source

`string`

### \_\_namedParameters?

#### filename?

`string` = `UNKNOWN_FILE`

## Returns

[`EditorParseResult`](https://getpromptscript.dev/api-reference/parser/src/interfaces/EditorParseResult/index.md)

## Example

```typescript
const { ast, ranges, errors } = parseForEditor('@identity {\n  role: "dev"\n  na\n}\n');
const block = ast.blocks[0]!;
ranges.get(block.loc.offset!)?.name; // { start: 1, end: 9 }
errors[0]?.range; // the "}" which came in place of a ":"
```