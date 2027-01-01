# absolutePathEnvironment()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: absolutePathEnvironment()

> **absolutePathEnvironment**(`environment?`): `ProcessEnv`

Defined in: [resolver/src/git-environment.ts:80](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/git-environment.ts#L80)

An environment whose PATH has no relative or empty entries, for a program that runs in a
checkout. Without any absolute entry PATH is left out, and the system default applies: an
empty PATH would search the checkout.

## Parameters

### environment?

`Readonly`\<`NodeJS.ProcessEnv`\> = `process.env`

The environment to copy

## Returns

`ProcessEnv`