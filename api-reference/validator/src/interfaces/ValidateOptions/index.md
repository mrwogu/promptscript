# ValidateOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ValidateOptions

Defined in: [validator/src/types.ts:223](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L223)

Options for standalone validate function.

## Extends

- [`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md)

## Properties

### allowedPatterns?

> `optional` **allowedPatterns?**: (`string` \| `RegExp`)[]

Defined in: [validator/src/types.ts:184](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L184)

Pattern sources exempt from blocked-patterns detection. A blocked pattern
is subtracted from the active set when its source text matches an entry
exactly.

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`allowedPatterns`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#allowedpatterns)

***

### blockedPatterns?

> `optional` **blockedPatterns?**: (`string` \| `RegExp`)[]

Defined in: [validator/src/types.ts:141](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L141)

Patterns to block in content (strings are converted to RegExp)

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`blockedPatterns`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#blockedpatterns)

***

### customRules?

> `optional` **customRules?**: [`ValidationRule`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationRule/index.md)[]

Defined in: [validator/src/types.ts:145](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L145)

Custom validation rules to add

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`customRules`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#customrules)

***

### disableRules?

> `optional` **disableRules?**: `string`[]

Defined in: [validator/src/types.ts:143](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L143)

Array of rule names to disable

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`disableRules`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#disablerules)

***

### excludes?

> `optional` **excludes?**: [`ValidationExclude`](https://getpromptscript.dev/api-reference/core/src/interfaces/ValidationExclude/index.md)[]

Defined in: [validator/src/types.ts:176](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L176)

Rule exclusions for specific imports, bound to the commit pinned in the
lockfile. Declared by the consumer in promptscript.yaml; an imported file
can never mute its own scan.

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`excludes`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#excludes)

***

### externalRoots?

> `optional` **externalRoots?**: `string`[]

Defined in: [validator/src/types.ts:164](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L164)

Absolute path roots holding imported (registry cache, vendored) content.
Heuristic content rules skip text located under these roots by default.

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`externalRoots`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#externalroots)

***

### forcedRules?

> `optional` **forcedRules?**: [`ForcedRules`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ForcedRules/index.md)

Defined in: [validator/src/types.ts:178](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L178)

Set for a release, which runs the security rules as errors

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`forcedRules`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#forcedrules)

***

### governance?

> `optional` **governance?**: [`GovernanceConfig`](https://getpromptscript.dev/api-reference/core/src/interfaces/GovernanceConfig/index.md)

Defined in: [validator/src/types.ts:200](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L200)

Governance settings from promptscript.yaml (`governance`). Policies check
approval roles against it; PS047 runs only when it is set.

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`governance`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#governance)

***

### ignoreHashes?

> `optional` **ignoreHashes?**: `boolean`

Defined in: [validator/src/types.ts:159](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L159)

Skip reference integrity checks

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`ignoreHashes`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#ignorehashes)

***

### importRoots?

> `optional` **importRoots?**: [`ImportRoot`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ImportRoot/index.md)[]

Defined in: [validator/src/types.ts:190](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L190)

Absolute roots holding imported content, keyed by import source and the
commit the lockfile pins for it. Computed by the compiler from the
lockfile (registry cache, vendor directory, reference roots).

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`importRoots`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#importroots)

***

### lockfile?

> `optional` **lockfile?**: [`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)

Defined in: [validator/src/types.ts:153](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L153)

Lockfile for reference integrity checks

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`lockfile`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#lockfile)

***

### logger?

> `optional` **logger?**: [`Logger`](https://getpromptscript.dev/api-reference/core/src/interfaces/Logger/index.md)

Defined in: [validator/src/types.ts:147](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L147)

Logger for verbose/debug output

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`logger`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#logger)

***

### models?

> `optional` **models?**: [`ModelsConfig`](https://getpromptscript.dev/api-reference/core/src/interfaces/ModelsConfig/index.md)

Defined in: [validator/src/types.ts:195](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L195)

Model catalog settings from promptscript.yaml (`models`). Custom profiles
extend the catalog; `supported` enables model set checks.

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`models`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#models)

***

### policies?

> `optional` **policies?**: [`PolicyDefinition`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PolicyDefinition/index.md)[]

Defined in: [validator/src/types.ts:149](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L149)

Policies for skill extensions and prompts

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`policies`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#policies)

***

### registryReferencePaths?

> `optional` **registryReferencePaths?**: `Map`\<`string`, `Map`\<`string`, `string`\>\>

Defined in: [validator/src/types.ts:157](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L157)

Canonical lock keys keyed by source file and declared reference

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`registryReferencePaths`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#registryreferencepaths)

***

### registryReferences?

> `optional` **registryReferences?**: `Set`\<`string`\>

Defined in: [validator/src/types.ts:155](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L155)

Set of resolved absolute paths that came from registry cache

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`registryReferences`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#registryreferences)

***

### releases?

> `optional` **releases?**: [`ReleasesConfig`](https://getpromptscript.dev/api-reference/core/src/interfaces/ReleasesConfig/index.md)

Defined in: [validator/src/types.ts:205](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L205)

Release settings from promptscript.yaml (`releases`). Policies check their
`environments` against it.

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`releases`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#releases)

***

### requiredGuards?

> `optional` **requiredGuards?**: `string`[]

Defined in: [validator/src/types.ts:134](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L134)

List of guards that must be present in

#### Guards

block

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`requiredGuards`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#requiredguards)

***

### rules?

> `optional` **rules?**: `Record`\<`string`, `"off"` \| [`Severity`](https://getpromptscript.dev/api-reference/validator/src/type-aliases/Severity/index.md)\>

Defined in: [validator/src/types.ts:132](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L132)

Override severity for specific rules (rule name -> severity or 'off')

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`rules`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#rules)

***

### scanExternalContent?

> `optional` **scanExternalContent?**: `boolean`

Defined in: [validator/src/types.ts:170](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L170)

Scan imported content under externalRoots with heuristic rules anyway.
Concrete security findings (decoded payloads, suspicious URLs) always scan.

#### Default

```ts
false
```

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`scanExternalContent`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#scanexternalcontent)

***

### skipPolicies?

> `optional` **skipPolicies?**: `boolean`

Defined in: [validator/src/types.ts:151](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L151)

Skip policy evaluation

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`skipPolicies`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#skippolicies)

***

### targets?

> `optional` **targets?**: [`ValidatorTarget`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorTarget/index.md)[]

Defined in: [validator/src/types.ts:139](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L139)

The targets of the project, to check `onlyFor` lists. A compile of one target needs all of
them too. The compiler adds the targets which it compiles.

#### Inherited from

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md).[`targets`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md#targets)

***

### validator?

> `optional` **validator?**: `Validator`

Defined in: [validator/src/types.ts:225](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L225)

Reuse an existing validator instance