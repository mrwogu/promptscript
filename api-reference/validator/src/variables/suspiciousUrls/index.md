# suspiciousUrls

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Variable: suspiciousUrls

> `const` **suspiciousUrls**: [`ValidationRule`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationRule/index.md)

Defined in: [validator/src/rules/suspicious-urls.ts:519](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/rules/suspicious-urls.ts#L519)

PS010: Detect suspicious URLs that may indicate security risks.

This rule flags:
- HTTP URLs (non-HTTPS) which may expose data in transit
- URL shorteners which can obscure malicious destinations
- URLs with suspicious query parameters that may exfiltrate credentials
- IDN homograph attacks (punycode domains impersonating popular services)
- Mixed script domains (Latin + Cyrillic) that may be deceptive