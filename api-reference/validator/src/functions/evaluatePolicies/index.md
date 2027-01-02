# evaluatePolicies()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: evaluatePolicies()

> **evaluatePolicies**(`policies`, `ast`, `record?`): [`PolicyViolation`](https://getpromptscript.dev/api-reference/core/src/interfaces/PolicyViolation/index.md)[]

Defined in: [validator/src/policy/evaluator.ts:321](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/policy/evaluator.ts#L321)

Evaluate a list of policy definitions against a resolved AST.

Finds the `@skills` block, iterates each skill, and runs every policy
against the relevant metadata. Returns all violations collected across
all skills and all policies.

## Parameters

### policies

[`PolicyDefinition`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PolicyDefinition/index.md)[]

Parsed policy definitions

### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

Resolved program AST

### record?

[`OriginRecord`](https://getpromptscript.dev/api-reference/core/src/classes/OriginRecord/index.md) = `...`

Where each file comes from, as the resolver recorded it

## Returns

[`PolicyViolation`](https://getpromptscript.dev/api-reference/core/src/interfaces/PolicyViolation/index.md)[]

Array of policy violations (empty when compliant)