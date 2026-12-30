# importExcludes

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Variable: importExcludes

> `const` **importExcludes**: [`ValidationRule`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationRule/index.md)

Defined in: [validator/src/rules/import-excludes.ts:57](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/validator/src/rules/import-excludes.ts#L57)

PS040: Per-import validation excludes must stay bound to the pinned commit.

Suppression of validation findings is declared by the consumer, never by the
scanned content, so an imported file cannot mute its own scan. Every exclude
records the commit it was reviewed at; when the lockfile pins a different
commit, the exclude stops applying and this rule fails the build with a
clear message, forcing the consumer to re-review the new content.