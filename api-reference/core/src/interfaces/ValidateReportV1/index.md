# ValidateReportV1

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ValidateReportV1

Defined in: [core/src/types/validate-report.ts:80](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/validate-report.ts#L80)

Report of `prs validate --format json`, version 1.

## Properties

### $schema

> **$schema**: `"https://getpromptscript.dev/schema/validate-report/v1.json"`

Defined in: [core/src/types/validate-report.ts:82](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/validate-report.ts#L82)

Schema URL, the version tag of the report

***

### errors

> **errors**: [`ValidateErrorV1`](https://getpromptscript.dev/api-reference/core/src/interfaces/ValidateErrorV1/index.md)[]

Defined in: [core/src/types/validate-report.ts:88](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/validate-report.ts#L88)

Errors of all validated files, in file order

***

### resolverWarnings?

> `optional` **resolverWarnings?**: `string`[]

Defined in: [core/src/types/validate-report.ts:95](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/validate-report.ts#L95)

Warnings of the resolver, each one once. They have no rule and no location, are not in the
counts, and do not change `success`. Absent when there are none.

***

### success

> **success**: `boolean`

Defined in: [core/src/types/validate-report.ts:86](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/validate-report.ts#L86)

False when there are errors, or warnings under `--strict`

***

### summary

> **summary**: [`ValidateSummaryV1`](https://getpromptscript.dev/api-reference/core/src/interfaces/ValidateSummaryV1/index.md)

Defined in: [core/src/types/validate-report.ts:97](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/validate-report.ts#L97)

Counts of errors and warnings

***

### version

> **version**: `1`

Defined in: [core/src/types/validate-report.ts:84](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/validate-report.ts#L84)

Major version of the report format, always 1

***

### warnings

> **warnings**: [`ValidateWarningV1`](https://getpromptscript.dev/api-reference/core/src/interfaces/ValidateWarningV1/index.md)[]

Defined in: [core/src/types/validate-report.ts:90](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/validate-report.ts#L90)

Warnings of all validated files, in file order