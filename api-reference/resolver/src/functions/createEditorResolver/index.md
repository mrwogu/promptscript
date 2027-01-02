# createEditorResolver()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: createEditorResolver()

> **createEditorResolver**(`options`): [`Resolver`](https://getpromptscript.dev/api-reference/resolver/src/classes/Resolver/index.md)

Defined in: [resolver/src/editor-resolver.ts:28](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/editor-resolver.ts#L28)

Create a resolver for an editor. It starts no Git, uses no network and changes no file. A
registry is read only from the vendor folder or from the cache.

Every result has the list `unverified`: the repositories whose files were read, but not
compared with the locked commit. Show it, and never write such a result to the disk. Only
`Compiler` refuses the options of this resolver. Nothing stops a caller which gives the AST of a
result to a formatter, so do not do this.

`registryPath` has to be in the Git repository of the project, in the cache or in a checkout of
`registryRepository` or `referenceRoots`. Write it in the same way as the path of the project or
of the copy, with the same letter case and the same links on the way, since it is compared
without a look at the disk. Another way to write the same place is refused.

A file has to be a regular one of at most 1 MB. One call resolves at most 500 files and found
skills with 20 MB together, 50 levels deep, in 10 seconds. The result of a file can be used again
in other places, up to 5,000 times with all files below it. The vendored copies which it uses can
have 100 MB together, since their hash needs all files. The limits are for normal mistakes. One
large step can still take long, so run it in a process which can be stopped. What is refused is
an error in the result, `resolve` does not throw it.

## Parameters

### options

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md)

Resolver options. `readOnly` is always on.

## Returns

[`Resolver`](https://getpromptscript.dev/api-reference/resolver/src/classes/Resolver/index.md)

A new Resolver instance