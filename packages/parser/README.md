# @promptscript/parser

> **Internal package** - Part of the [PromptScript](https://github.com/mrwogu/promptscript) monorepo.

Chevrotain-based parser for PromptScript language.

## Status

This is an internal package bundled into `@promptscript/cli`. It is not published to npm separately.

## Architecture

```
  .prs source text
        |
        v
  +------------+     +----------------+     +-------------+
  |   Lexer    |---->|    Parser      |---->|   Visitor   |
  |  (PSLexer) |     | (Chevrotain    |     | (CST -> AST |
  |  tokenize  |     |  grammar)      |     |  transform) |
  +------------+     +----------------+     +-------------+
        |                   |                      |
    Token stream     Concrete Syntax Tree   CanonicalProgram
```

The parser uses [Chevrotain](https://chevrotain.io/) for lexing and parsing, then
transforms the Concrete Syntax Tree (CST) into an immutable, source-ordered
canonical AST via a visitor. The original mutable AST remains available through
the legacy parse functions.

## API

### Parse Functions

| Function                          | Description                                                             |
| :-------------------------------- | :---------------------------------------------------------------------- |
| `parse(input)`                    | Parse source text to a mutable compatibility AST and diagnostics        |
| `parseOrThrow(input)`             | Parse source text to a mutable compatibility AST, throwing on failure   |
| `parseFile(path)`                 | Parse a `.prs` file to a mutable compatibility AST                      |
| `parseFileOrThrow(path)`          | Parse a `.prs` file to a mutable compatibility AST, throwing on failure |
| `parseCanonical(input)`           | Parse source text to an immutable, source-ordered canonical AST         |
| `parseCanonicalOrThrow(input)`    | Parse to a canonical AST, throwing `ParseError` on failure              |
| `parseCanonicalFile(path)`        | Parse a `.prs` file from disk to a canonical AST                        |
| `parseCanonicalFileOrThrow(path)` | Parse a `.prs` file from disk to a canonical AST, throwing on failure   |

With `tolerant: true` (or its alias `recovery`) the AST is there for every
source, next to the errors of the normal parse. Each declaration is then parsed
on its own, so a broken one does not change the others. Such an AST misses parts
of the source. Check `errors` before you compile it. Without the option a source
with an error has the AST `null`.

### Lexer

| Export            | Description                             |
| :---------------- | :-------------------------------------- |
| `PSLexer`         | Chevrotain lexer instance               |
| `tokenize(input)` | Tokenize source text into a token array |

### Parser & Visitor

| Export               | Description                           |
| :------------------- | :------------------------------------ |
| `PromptScriptParser` | Chevrotain parser class               |
| `createParser`       | Create an isolated parser instance    |
| `parser`             | Deprecated shared parser instance     |
| `createVisitor`      | Create an isolated CST-to-AST visitor |
| `visitor`            | Deprecated shared visitor instance    |

Parse helpers give every request exclusive ownership of a parser and a fresh
visitor, so concurrent and reentrant parses cannot observe each other's tokens,
diagnostics, or environment providers. Parser instances are pooled and reset on
release, which keeps Chevrotain's grammar analysis cost out of the parse path.

The `parser` and `visitor` exports remain for backward compatibility but are
deprecated: both accumulate request state, so sharing them across concurrent or
reentrant calls cross-contaminates results. Use `createParser` and
`createVisitor` instead.

### Editor

| Export                  | Description                                                     |
| :---------------------- | :-------------------------------------------------------------- |
| `parseForEditor(input)` | Tokens, comments, errors, ranges and an AST also of broken text |

### Types

| Type                   | Description                                                  |
| :--------------------- | :----------------------------------------------------------- |
| `ParseOptions`         | Options for parse functions                                  |
| `ParseResult`          | Mutable compatibility AST and errors                         |
| `CanonicalParseResult` | Immutable canonical AST and errors                           |
| `Comment`              | A `#` comment or blank-line run: kind, text, location, depth |

Both parse results also carry `comments`, the `#` comments of the source in
order. Each blank-line run outside a string or text block is listed too, as an
entry with `kind: 'blank'` and empty `text`; real comments have
`kind: 'comment'`. Neither is part of the AST, so the resolver, validator and
formatters never see them.

## Usage (internal)

```typescript
import { parse, parseOrThrow, parseFile } from '@promptscript/parser';
import type { ParseResult } from '@promptscript/parser';

// Parse with error recovery
const result: ParseResult = parse(sourceText);
if (result.errors.length > 0) {
  // handle diagnostics
}

// Parse or throw
const ast = parseOrThrow(sourceText);

// Parse from file
const fileResult = await parseFile('./project.prs');
```

Use `parseCanonical` or `parseCanonicalOrThrow` for new integrations that need
exact top-level and block-body source order.

## Editor support

`parseForEditor(source, { filename? })` returns all an editor needs from one
parse. It never throws and reads no files. `@promptscript/parser/editor` has the
same function without the file helpers of the parser. A bundle for the browser
still needs a stub for `node:fs`, because `@promptscript/core` imports it.

```typescript
import { parseForEditor } from '@promptscript/parser';

const source = '@use ./base as b\n@identity {\n  role: "dev"\n  na\n}\n';
const { ast, tokens, comments, errors, ranges } = parseForEditor(source);

const use = ranges.get(ast.uses[0]!.loc.offset!)!;
source.slice(use.path!.start, use.path!.end); // ./base

const role = ranges.get(ast.blocks[0]!.body.entries[0]!.loc.offset!)!;
source.slice(role.value!.start, role.value!.end); // "dev"

errors[0]!.message; // Expected ":" and a value after "na".
```

| Field      | Description                                                                    |
| :--------- | :----------------------------------------------------------------------------- |
| `ast`      | Canonical AST, also of a broken source                                         |
| `tokens`   | Type, `start` and `end` of each token, `isOpen` when its quotes are not closed |
| `comments` | The same as in `ParseResult`                                                   |
| `errors`   | Message, code and range, at most one for each line, empty for a good source    |
| `ranges`   | Ranges of a node by its `loc.offset`                                           |

The type of a token is one of `EDITOR_TOKEN_TYPES`.

A node has the range `full` and, where they exist, `name`, `path`, `alias`,
`value`, `defaultValue` and `body`.

Ranges are 0-based offsets in UTF-16 code units, `end` is not included. They
index the source as it is given, so a byte order mark and both characters of a
CRLF count. `line` and `column` of a `loc` are 1-based, and a byte order mark has
no column. The ranges are not part of the AST, so a `loc` is the same in every
parse.

In a broken source:

- A field without a value and a list item without a text are left out of the AST.
  Their tokens are in `tokens`.
- `@use ./` is there with the typed part in `path.raw`, `@re` is an empty block.
- An open string ends with its line. An open text ends before the next line which
  starts a declaration.
- A closed text stays whole. When it is not clear which quotes are open, the
  declarations behind them are left out, so the words of a text do not become
  imports or blocks.

## Printing

`printProgram(program, comments?)` turns a `CanonicalProgram` back into `.prs`
source (2-space indent). Pass the `ast` and `comments` from `parseCanonical`.

```
  source --parseCanonical--> { ast, comments } --printProgram--> source
```

```typescript
import { parseCanonical, printProgram } from '@promptscript/parser';

const source = `# who we are
@identity {
  name: "demo" # short name
  # why
  tags: ["a", "b"]
}
`;

const { ast, comments, errors } = parseCanonical(source);
if (ast && errors.length === 0) {
  console.log(printProgram(ast, comments));
}
```

This prints the source back unchanged:

```
# who we are
@identity {
  name: "demo" # short name
  # why
  tags: ["a", "b"]
}
```

What is kept:

- Declarations and block entries in the order the author wrote them
  (`@meta`, `@inherit`, `@use`, blocks, `@extend` and `@override` are not regrouped).
- Comments: above an entry or declaration, trailing on a line, after the last
  entry of a block, inside nested objects and arrays, and next to `@meta` fields
  and `params` definitions. A `#` inside a string
  or text block is content, not a comment.
- Blank lines: one or more in the source stay as one. None are added, and none
  are kept right after an opening or before a closing brace or bracket, or at
  the start or end of the file. Blank lines inside a text block are content.
- Numbers (no exponent notation) and `${VAR}` references.

Arrays stay on one line while the line fits in 100 characters; longer ones, and
arrays of objects, print one element per line.

Printing is stable: printing the reparsed output gives the same text. Without
`comments`, no comments and no blank lines are printed, so declarations follow
each other on consecutive lines. A non-finite number in a hand-built AST
throws.

Known limits:

- A comment inside the value of an enum type of a `@meta` field moves after that
  field.
- Comments inside the parameter list of `@use` or `@inherit` are printed on
  their own lines before the next declaration.
- Blank lines inside the parameter list of `@use` or `@inherit` are dropped.
- `@meta` fields are ordered by `MetaBlock.fieldLocs`. If a hand-built or merged
  program lacks a position, they keep the order of `fields`, with `params` last.

## License

MIT
