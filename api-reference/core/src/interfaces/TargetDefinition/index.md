# TargetDefinition

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: TargetDefinition

Defined in: [core/src/target-catalog.ts:67](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-catalog.ts#L67)

Complete metadata for a single built-in target.

## Extends

- [`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md)

## Properties

### defaultVersion

> `readonly` **defaultVersion**: `string`

Defined in: [core/src/target-capabilities.ts:51](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L51)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`defaultVersion`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#defaultversion)

***

### displayName

> **displayName**: `string`

Defined in: [core/src/target-catalog.ts:71](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-catalog.ts#L71)

Human-readable product name, for UI and docs

***

### family

> **family**: [`TargetFamily`](https://getpromptscript.dev/api-reference/core/src/type-aliases/TargetFamily/index.md)

Defined in: [core/src/target-catalog.ts:75](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-catalog.ts#L75)

Target family for classification

***

### features

> **features**: [`DefaultFeatureProfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/DefaultFeatureProfile/index.md)

Defined in: [core/src/target-catalog.ts:79](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-catalog.ts#L79)

Default feature profile

***

### featureSupport

> `readonly` **featureSupport**: `Readonly`\<`Record`\<`string`, [`TargetFeatureStatus`](https://getpromptscript.dev/api-reference/core/src/type-aliases/TargetFeatureStatus/index.md)\>\>

Defined in: [core/src/target-capabilities.ts:55](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L55)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`featureSupport`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#featuresupport)

***

### hooks

> `readonly` **hooks**: [`HookCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/HookCapability/index.md)

Defined in: [core/src/target-capabilities.ts:56](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L56)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`hooks`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#hooks)

***

### mcpConfigFormat

> `readonly` **mcpConfigFormat**: `"json"` \| `"toml"` \| `null`

Defined in: [core/src/target-capabilities.ts:65](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L65)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`mcpConfigFormat`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#mcpconfigformat)

***

### mcpConfigPath

> `readonly` **mcpConfigPath**: `string` \| `null`

Defined in: [core/src/target-capabilities.ts:64](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L64)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`mcpConfigPath`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#mcpconfigpath)

***

### name

> **name**: [`KnownTarget`](https://getpromptscript.dev/api-reference/core/src/type-aliases/KnownTarget/index.md)

Defined in: [core/src/target-catalog.ts:69](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-catalog.ts#L69)

Canonical target name (matches KnownTarget union member)

***

### outputPath

> **outputPath**: `string`

Defined in: [core/src/target-catalog.ts:73](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-catalog.ts#L73)

Default output file path

***

### readPaths

> `readonly` **readPaths**: readonly `string`[]

Defined in: [core/src/target-capabilities.ts:62](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L62)

Files which the tool reads, also when the configured version does not write them. `<name>`
denotes an entry name. It has only documented files, so a tool can read more.

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`readPaths`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#readpaths)

***

### referencesMode

> `readonly` **referencesMode**: [`TargetReferenceMode`](https://getpromptscript.dev/api-reference/core/src/type-aliases/TargetReferenceMode/index.md)

Defined in: [core/src/target-capabilities.ts:53](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L53)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`referencesMode`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#referencesmode)

***

### resources

> `readonly` **resources**: readonly [`TargetResourceCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetResourceCapability/index.md)[]

Defined in: [core/src/target-capabilities.ts:57](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L57)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`resources`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#resources)

***

### sectionProfile

> `readonly` **sectionProfile**: [`SectionProfile`](https://getpromptscript.dev/api-reference/core/src/type-aliases/SectionProfile/index.md)

Defined in: [core/src/target-capabilities.ts:67](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L67)

Section set the target renders.

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`sectionProfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#sectionprofile)

***

### sections

> `readonly` **sections**: [`TargetSectionMap`](https://getpromptscript.dev/api-reference/core/src/type-aliases/TargetSectionMap/index.md)

Defined in: [core/src/target-capabilities.ts:54](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L54)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`sections`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#sections)

***

### skillPath

> **skillPath**: [`SkillPathConfig`](https://getpromptscript.dev/api-reference/core/src/interfaces/SkillPathConfig/index.md)

Defined in: [core/src/target-catalog.ts:77](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-catalog.ts#L77)

Skill path configuration

***

### unsupportedBlocks

> `readonly` **unsupportedBlocks**: readonly `string`[]

Defined in: [core/src/target-capabilities.ts:63](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L63)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`unsupportedBlocks`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#unsupportedblocks)

***

### versionAliases

> `readonly` **versionAliases**: `Readonly`\<`Record`\<`string`, `string`\>\>

Defined in: [core/src/target-capabilities.ts:52](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L52)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`versionAliases`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#versionaliases)

***

### versions

> `readonly` **versions**: [`TargetVersionMap`](https://getpromptscript.dev/api-reference/core/src/type-aliases/TargetVersionMap/index.md)

Defined in: [core/src/target-capabilities.ts:50](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-capabilities.ts#L50)

#### Inherited from

[`TargetCapability`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md).[`versions`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetCapability/index.md#versions)