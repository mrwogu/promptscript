# Language Server API

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# language-server/src

Language server of PromptScript. The analysis functions are pure: they take
the text of a file and know nothing about an editor.

## Interfaces

- [FileFacts](https://getpromptscript.dev/api-reference/language-server/src/interfaces/FileFacts/index.md)
- [ImportPlace](https://getpromptscript.dev/api-reference/language-server/src/interfaces/ImportPlace/index.md)
- [NamePlace](https://getpromptscript.dev/api-reference/language-server/src/interfaces/NamePlace/index.md)
- [Navigation](https://getpromptscript.dev/api-reference/language-server/src/interfaces/Navigation/index.md)
- [Outline](https://getpromptscript.dev/api-reference/language-server/src/interfaces/Outline/index.md)
- [RuleReading](https://getpromptscript.dev/api-reference/language-server/src/interfaces/RuleReading/index.md)

## Variables

- [RULE\_READINGS](https://getpromptscript.dev/api-reference/language-server/src/variables/RULE_READINGS/index.md)

## Functions

- [completions](https://getpromptscript.dev/api-reference/language-server/src/functions/completions/index.md)
- [definitionsAt](https://getpromptscript.dev/api-reference/language-server/src/functions/definitionsAt/index.md)
- [diagnose](https://getpromptscript.dev/api-reference/language-server/src/functions/diagnose/index.md)
- [formatEdits](https://getpromptscript.dev/api-reference/language-server/src/functions/formatEdits/index.md)
- [hoverAt](https://getpromptscript.dev/api-reference/language-server/src/functions/hoverAt/index.md)
- [localImportTarget](https://getpromptscript.dev/api-reference/language-server/src/functions/localImportTarget/index.md)
- [outline](https://getpromptscript.dev/api-reference/language-server/src/functions/outline/index.md)
- [readNavigation](https://getpromptscript.dev/api-reference/language-server/src/functions/readNavigation/index.md)
- [referencesAt](https://getpromptscript.dev/api-reference/language-server/src/functions/referencesAt/index.md)
- [splitLines](https://getpromptscript.dev/api-reference/language-server/src/functions/splitLines/index.md)
- [startServer](https://getpromptscript.dev/api-reference/language-server/src/functions/startServer/index.md)
- [toRange](https://getpromptscript.dev/api-reference/language-server/src/functions/toRange/index.md)