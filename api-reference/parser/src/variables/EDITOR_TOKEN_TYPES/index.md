# EDITOR_TOKEN_TYPES

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Variable: EDITOR\_TOKEN\_TYPES

> `const` **EDITOR\_TOKEN\_TYPES**: readonly \[`"TextBlock"`, `"StringLiteral"`, `"NumberLiteral"`, `"EnvVar"`, `"True"`, `"False"`, `"Null"`, `"Identifier"`, `"Range"`, `"Enum"`, `"StringType"`, `"NumberType"`, `"BooleanType"`, `"PathReference"`, `"RelativePath"`, `"UrlPath"`, `"SshPath"`, `"Meta"`, `"Inherit"`, `"Use"`, `"As"`, `"Into"`, `"Extend"`, `"At"`, `"LBrace"`, `"RBrace"`, `"LBracket"`, `"RBracket"`, `"LParen"`, `"RParen"`, `"TemplateOpen"`, `"TemplateClose"`, `"Colon"`, `"Comma"`, `"Equals"`, `"Question"`, `"Bang"`, `"Dot"`, `"DotDot"`, `"Dash"`\]

Defined in: [parser/src/editor.ts:14](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/editor.ts#L14)

The types of the tokens which the editor gets. A spec compares them with the lexer.