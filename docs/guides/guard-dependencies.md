---
title: Guard Dependencies
description: Inject shared guard context using requires in @guards
---

# Guard Dependencies

The `requires` field in `@guards` lets one guard declare that it depends on another. When a guard is applied, all its required guards are automatically injected alongside it — without duplicating configuration across every entry.

## Overview

Large projects often have guards that share common context. For example, an API controller guard might need the same validation rules and security rules that apply to the validator and security guard files respectively. Instead of repeating those rules everywhere, use `requires` to declare the dependency once:

```mermaid
flowchart LR
    A["api-controllers\n(requires: api-validation, api-security)"]
    B["api-validation"]
    C["api-security\n(requires: api-validation)"]

    A --> B
    A --> C
    C --> B
```

When `api-controllers` is resolved, the compiler automatically includes `api-validation` and `api-security`. Because `api-security` also requires `api-validation`, the final resolved set is deduplicated: each guard appears only once.

## Basic Syntax

Add a `requires` array to any named guard entry:

```promptscript
@meta {
  id: "my-project"
  syntax: "1.2.0"
}

@guards {
  "api-controllers": {
    applyTo: ["**/*.controller.ts"]
    requires: ["api-validation", "api-security"]
    content: """
      Controller coding standards:
      - Use dependency injection for all services
      - Return typed response objects
    """
  }

  "api-validation": {
    applyTo: ["**/*.validator.ts"]
    content: """
      Validation rules:
      - Use class-validator decorators
      - Always return typed validation results
    """
  }

  "api-security": {
    applyTo: ["**/*.guard.ts"]
    requires: ["api-validation"]
    content: """
      Security guard rules:
      - Validate JWT tokens before processing
      - Log all unauthorized access attempts
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgSATwC0NZgCsYjLPLES4i9hkKz5ARgoAmCgAZdrAL5ix3AOYBXDNSlxheuSAYaBDKLOzUzFCwtPKyouISgkHkigAqzLLI8gBU2QD02RRhWBFRMNQUWHDyALr+EtQwAI7uEI1wmfJBIQBuGFDS2BBs8nQB3cpwWu7UEFiKtfWCxZxYpiC6GwmJggDCbCWR0cvMUhCsroJwAqxSXj6ISxLKggCqU4JSMGicX6yMikkrE02mG4jAzGoSSiV3KPQgjHgT0ELwASvwZuJ5j8pIJ2mg2B9mAAjEFVJabewSJysfxdYLKPoDO5YMGxPzbJJoFLpTogXIFChMwZYSGVaogOqclbsdaUzkSABq-RFYLx7lgHWRL3eMGWUAwcDgjJVLMhny0kOwkOqCpRggAglAAO4YRS+RpYTGCbEwXHCllq9oa8mcylbanOBL0kJTRgzOYLJAcnbJKBpDKCLL8-KFDz3cWLTmNFpteB8iYBoYjSVLGVrALynYSADK01m80E+e86s1jztL2VzOweoAUgB1VI+5gAa04vmJMAhjUEakRRvOrm1ggAMsxLv0oIJ3KwMO5cJCIAAvP1JRjr3zYDhkUM7cP+GkOEAOGoMVbURR8CIUhyBgKhaBABgenKOAwXwMxvyAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The `requires` values must be names of other guards defined in the same (or inherited) `@guards` block. A guard is an entry written as an object. A plain value, such as a string, is not one.

## Transitive Dependencies

Dependencies are resolved transitively. If guard A requires B, and B requires C, then A automatically gets both B and C injected — no need to explicitly list C in A's requires.

```promptscript
@guards {
  "feature-a": {
    applyTo: ["apps/feature-a/**/*.ts"]
    requires: ["shared-logging"]         # Gets: shared-logging + base-config
    content: "Feature A rules."
  }

  "shared-logging": {
    requires: ["base-config"]            # Gets: base-config
    content: "Always use structured JSON logging."
  }

  "base-config": {
    content: "Follow project-wide coding standards."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH351NwxqcWVAq3DwGGw3ahgAWgwIsOrg4Iw0ckcAFWYw5AietDgAejB6rEaWjAmAKkWlilMIgF044KaARzcIJrhhiLgcculmqGZ1dQhWdU2u5+C+AHFhY9lzpvErm7uD14AGpeAAjDBwFosViQR41YIwjjsFIgABiMzmvAAgrxqG5YHAKHlgoVWHFTj9LtdbvdHkheJ0unsDkcTiAIVDmjC4U8Xvz3p8wpzoWxeQidGxkVhUdioOYnMo3FDZFh8YxZr9eAApADKAHkAHK8GmA9TEkBxMkUjmQ0WwiD0jrbSXsTgy2po5hQa7meyuABWMA1zXMECkkvEdNVGE85UqFqtPnyIHyGwY7uojnwRFI5BgVFoIAYADcYLQIGx8KlU0A" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Resolving `feature-a` produces: `feature-a` + `shared-logging` + `base-config`.

## Guards as Context Libraries

A guard without an `applyTo` field is never directly applied to any files — it exists only to be pulled in via `requires`. This pattern is useful for shared context that multiple guards need:

```promptscript
@guards {
  "typescript-rules": {
    applyTo: ["**/*.ts"]
    requires: ["shared-conventions"]
    content: """
      TypeScript-specific rules:
      - No implicit any types
      - Prefer interfaces over type aliases
    """
  }

  "react-rules": {
    applyTo: ["**/*.tsx"]
    requires: ["shared-conventions"]
    content: """
      React-specific rules:
      - Use functional components with hooks
      - Apply OnPush change detection
    """
  }

  "shared-conventions": {
    # No applyTo — used only via requires
    content: """
      Shared project conventions:
      - Use kebab-case for file names
      - Prefer named exports
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH351NwxqcWVAq3CQLEc0eEZqCDQsAFpqN1g4CLDq4OCMNHJHABVmMOQIgCoZgHoZilMIgF044OoYAEc3CC24KYi4HHLpdpZWADdOLAg2XpB1muDLjnYUkFivl8GxhpgAGVmq0OnBGowIJBGLwuj1EBtBu1eAA5eQQaIQSFYMSsRwKAG9X7BZEABS2YBg1GsHGoYAwjAMzBu1PqjTEUAgGDg8ER3zywUKrDiES2DI6cN5SF4A0Gw1GEyOIDmi2WcEIa0RW12+3gSpOZ3EFzYN3Y91Yj2egx0bHeWE+-OJvAASjBxe1wTBIdDYd09YiSbwAKo8lQeRh3NgYKA2shsW7KcwmHC8HDMZgAayJ1sDAEERlB8QB5ViktwnHSnVjqOxSDgR818r7NuJCkUgA1bI2XU2Ri19GWIvhosQF8byQAoBLxy9JDKxC7wrlzYTs9gdEW9bg6W07Aacu-ZXAArL04nu3c2HAO8ZEhuwZmAAIwwj4u3LsYGY1MgsF4rFIvJOmSFJUn+AEyEQaBfisvz8j8go+PkID5KsDC3NQjj4EQpDkDAVC0CADAsnA5r4KkyFAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

`shared-conventions` is a pure context library: it will never be applied on its own, but its content is injected into both `typescript-rules` and `react-rules` whenever they apply.

## Depth Limit

Dependency resolution stops at a maximum depth to prevent runaway chains. The default depth is **3**.

If your dependency chain exceeds the default, configure a higher limit in `promptscript.config.yaml`:

```yaml
validation:
  guardRequiresDepth: 5
```

This sets the maximum depth to 5 levels of transitive dependencies.

## Cycle Detection

A circle inside the depth limit, so up to 3 guards by default, stops compilation with an error:

```
PS2030: Circular guard dependency detected: a → b → a
```

A circle longer than the depth limit compiles, and only gets the PS022 warning.

To fix a cycle, reorganize the guards so that shared content lives in a dependency-free guard and both cyclic guards require it:

```promptscript
# Before (cycle):
# a requires b, b requires a  ← error

# After (fixed):
@guards {
  "shared": {
    content: "Shared rules."
  }

  "a": {
    applyTo: ["..."]
    requires: ["shared"]
    content: "Rules for a."
  }

  "b": {
    applyTo: ["..."]
    requires: ["shared"]
    content: "Rules for b."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fHz4AIRgwZmo7AApGR0ZYAEpEYrFeKoBHNwgq5QAjOl4+9pgunoNRXkAEwl4YaldqItY+AEEwDmpeashCaWaffnU3DGpxZUCrcJA4HBPpCLCL4OCWdk4sFJAAZVuqmWo3LA4BQ8sFCqw4hEMA9eE9nhg0ORHAAVZhhZARChYiIAXTiwU63V66IiNzu3hAeMuLzYHHYnwASoCDBVNhgQSA4uDISA+jC4cEEUjUSSQFiOVTniMxsTeBjrr97pT8Tpae9GczlKyhhyuT58iB8jiGO9qI58ERSOQYFRaCAGAA3OZwCBsfCpQ1AA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

## Validation

The validator checks guard dependencies:

| Rule  | Code    | Description                                      |
| ----- | ------- | ------------------------------------------------ |
| PS022 | warning | Circular guard dependency detected               |
| PS024 | warning | `requires` references a name that is not a guard |

Run validation to check your guards:

```bash
prs validate
```

## Best Practices

1. **Use context libraries** — extract shared content into guards without `applyTo` and pull them in via `requires`.
2. **Keep chains shallow** — aim for at most 2–3 levels of nesting for readability.
3. **Name clearly** — guard names appear in error messages and output files; prefer `kebab-case` descriptive names.
4. **Avoid cycles** — if you find yourself needing a cycle, it is a signal that shared content should be extracted to a separate guard.
5. **Increase depth deliberately** — only raise `guardRequiresDepth` when you have a genuine need for deep chains, not as a workaround for cycles.
