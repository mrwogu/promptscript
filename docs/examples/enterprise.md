---
title: Enterprise Example
description: 'Full enterprise PromptScript setup: organization base, compliance and security layers, design system, and governed project configs.'
---

# Enterprise Example

Complete enterprise PromptScript deployment with central governance.

## Architecture

```mermaid
flowchart TB
    subgraph Central["Central Registry (GitHub)"]
        org["@acme/base<br/>Organization standards"]
        sec["@acme/security<br/>Security policies"]
        comp["@acme/compliance<br/>Compliance rules"]
    end

    subgraph Teams["Team Registries"]
        fe["@acme/frontend"]
        be["@acme/backend"]
        mobile["@acme/mobile"]
        data["@acme/data"]
    end

    subgraph Projects["100+ Projects"]
        p1["web-app"]
        p2["api-gateway"]
        p3["mobile-app"]
        p4["data-pipeline"]
    end

    org --> fe
    org --> be
    org --> mobile
    org --> data

    sec --> fe
    sec --> be
    sec --> mobile
    sec --> data

    comp --> fe
    comp --> be

    fe --> p1
    be --> p2
    mobile --> p3
    data --> p4
```

## Central Registry

### Repository Structure

```
acme-promptscript-registry/
├── README.md
├── CHANGELOG.md
├── CODEOWNERS
├── @acme/
│   ├── base.prs              # Organization base
│   ├── security.prs          # Security standards
│   ├── compliance.prs        # Compliance (SOC2, GDPR)
│   └── design-system.prs     # Shared @acme/ui skills
├── @frontend/
│   ├── base.prs              # Frontend team base
│   ├── react.prs             # React-specific
│   └── vue.prs               # Vue-specific
├── @backend/
│   ├── base.prs              # Backend team base
│   ├── node.prs              # Node.js
│   └── python.prs            # Python
├── @mobile/
│   ├── base.prs
│   ├── ios.prs
│   └── android.prs
├── @data/
│   └── base.prs
└── @fragments/
    ├── testing.prs
    ├── documentation.prs
    └── ci-cd.prs
```

### @acme/base.prs

```promptscript
@meta {
  id: "@acme/base"
  syntax: "1.0.0"
  org: "ACME Corporation"
}

@identity {
  """
  You are an AI coding assistant at ACME Corporation.

  ## Core Values

  - **Quality First**: Write production-ready code
  - **Security Always**: Security is not optional
  - **User Focus**: Consider the end user
  - **Team Player**: Write code others can maintain

  ## Standards

  Follow ACME Engineering Standards v3.0
  (https://wiki.acme.com/engineering-standards)
  """
}

@standards {
  code: [
    "Code review required with minimum 2 approvers",
    "Document all public APIs",
    "Add inline comments for complex logic",
    "Write tests for all code (80% coverage)"
  ]

  git: [
    "Use conventional commits format",
    "Branch naming: type/TICKET-description",
    "Signed commits required"
  ]

  deployment: [
    "Environments: dev, staging, prod",
    "Production requires team-lead and security approval"
  ]
}

@restrictions {
  - "Never commit secrets, credentials, or API keys"
  - "Never bypass code review for production changes"
  - "Never deploy without passing CI/CD"
  - "Never ignore security scanner findings"
  - "Never use deprecated dependencies with known CVEs"
  - "Never store PII in logs"
}

@shortcuts {
  "/standards": "Review against ACME standards"
  "/security": "Security review"
  "/perf": "Performance review"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEhuGRnwD0AIwxwY8sRLgBPdhkKz5ARgoAGKzvGDm1AOamQAQQDCAWQCig9w7QHbAg2WwBfMTFuaU4sCCx9YV05EB1UuwBNZgBXQQxqGDzxVwBJQRYpCFZHPLg4CDgBdjysQQ8fPwCguLYKSLsAYgHOgsEANQwobPh+iQBaQQAqRYBFbMn4xIAxCFosZdkAdWp4wppmKWzGHtY5gowpRIrtOwXlgGUYRmyThLaoADuGH0cAOgk+31+iQaglYzFazDQN0myTeiwAqlpqIItsxvqDFrJ-Kx6lIYNjcIVOFJBNksailosACowUiCAAKUGB5LBx1O5QuhXhOHJcHKGHEJAwVQEVVmgiG4KaUnyUjg8txUCgzABbS8vm81SqMHJVRq72VqrFADcAMw2OwAChwWCwaDgiBUKgBEAA1hAKEo+BQWCQVJxHMbTdU5o0JSrqGqAJTJNLhfrcOOsBNqpJ2Z6yZDJCTyfxkwQFa0QGC6goAR2yuxgNJ9uEEJCqEBI2RIggATHk0OdraL5HRiykACJ4nuxPJawRobJqKAQRhtdkldUgcd2EtuKQ0qqr1iFUN8dhisAOAVkWCEQTayOMMcT+R8jiCDiNK83yZQAVy0dAAOSwAFIBRHagMEcGAU3SCQAF15UjLBCzfEBMTPNgR3YEJWEmW8OywX9qClLBXz3FIACFoNYRgcFhUgzVkBI0BgFQmRKdwAGlvCZOYyTgRgTiRfDKIkfd3ggRxTxpc94jFetGwKKRbCQ+UyXIZh9AvNDBCLKj5ENKtqDYPSPUEMlrToQQ40japbPONSdww9kzMua58IrGAGybMUOFIOZYAeIoaS0SFNkHYcUQQwRkNYCJWCiApGhOLy2DFURXhSAA5GAoKI+I7K+AoSNskTm1iCBJjgWyb1cTdBF9GAQXUwQFnkfLCrUfRMDqQDCkratdWvbFnKuG5yhwCVYO3BkuoK8krJgbTElbHAclafr6mqPwShUdxJ3azqQG65aZLhUYIp+KLhIlU9sUgbMzXmnLFsKulCi0gpGGwZsVvY7NOEYasxQ25q4QBcR3DGbw3vmPKluxRoHEKTcyiqR9mEcN6kqiOBNuoLBvhIvN9xULMc23FwACUCpGvJHGlElWnaXwqatdr5Epr5boSeQXAhfnEmGmtuZAFR2OoMBBZSdlyTGqV6KGhnxfSMIQDCRCGFiah9HwIhSHIGAqFoHcQCg+o2HwMwtaAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### @acme/security.prs

```promptscript
@meta {
  id: "@acme/security"
  syntax: "1.0.0"
}

@identity {
  """
  Apply ACME security standards to all code.
  Security is everyone's responsibility.
  """
}

@standards {
  authentication: [
    "Use OAuth 2.0 / OIDC",
    "MFA required (TOTP or WebAuthn)",
    "Session timeout: 3600 seconds",
    "Enable refresh token rotation"
  ]

  authorization: [
    "RBAC with ABAC extensions",
    "Apply least privilege principle",
    "Audit logging required"
  ]

  dataProtection: [
    "Encrypt at rest with AES-256",
    "Encrypt in transit with TLS 1.3",
    "Mask PII in all outputs",
    "Follow data classification for retention"
  ]

  dependencies: [
    "Daily vulnerability scanning",
    "Critical vulnerabilities block deployment",
    "High vulnerabilities: fix within 7 days",
    "Medium vulnerabilities: fix within 30 days"
  ]

  secrets: [
    "Store in HashiCorp Vault",
    "Rotate every 90 days",
    "Never store secrets in code"
  ]
}

@restrictions {
  - "Never store passwords in plain text"
  - "Never log sensitive data (passwords, tokens, PII)"
  - "Never use MD5 or SHA1 for security purposes"
  - "Never disable TLS certificate verification"
  - "Never use eval() or similar unsafe functions"
  - "Never trust user input without validation"
  - "Never expose stack traces in production"
  - "Always use parameterized queries (no SQL concatenation)"
  - "Always validate and sanitize file uploads"
  - "Always implement rate limiting for APIs"
}

@knowledge {
  """
  ## Security Resources

  - Security Guidelines: https://wiki.acme.com/security
  - Incident Response: https://wiki.acme.com/incident-response
  - Security Training: https://learn.acme.com/security
  - Bug Bounty: https://hackerone.com/acme

  ## Contacts

  - Security Team: security@acme.com
  - Incident Hotline: +1-800-SEC-ACME
  - Slack: #security-help
  """
}

@shortcuts {
  "/threat-model": "Help create a threat model"
  "/vuln-check": "Check for common vulnerabilities"
  "/secure-code": "Review code for security issues"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEhuGRnwD0cGIwCu1CFgCe8sRLh72GQrPkBGCgAY7h1gF8xY7tM5Zde4UbkhDAPFBAEE0ch8QgGEAWQBRQXUtHX1EgVYpDGopOEEsZkEMKChBFikYCj8AZQ1tb0lcmAA3GGo9NhgAclzqeDQ2OAgAI2hvSuDAxxdWNzh0zOzc0WCMTVxPCEZsCDZZZD8JeQBVdUEAeRC1nEEAJjtBFXOASQARKPk6A-8YgDEQwV6AEdNBBelJBAAKAAqZyhAAVBMxqIIAOowIaXXCsACUHy+8hqcEGbDyED4zDWsgAzAA2Wy2RIaNg5PHBQ4gOKsDBDWAAmBgXpwa75ADWnABzAEXjYjgkAF1XCsrkiIAAvba7QT7Nn+ABKACFooIAO66a4hQ1RQREDisYl21kSdlhCKCWAYOaCGgQJrQGAAcxgXp0rEYEHIMEdTvklykujdzH9-ogrH9fOBoJgUllggVM2CmQEcOoko00tYe3xHNDbTQWEK9cF9dNuFCcSqAFobgBWGlR9mcxi1+spvLUDB2+Mt65QgAyVUENip-e+HpFgjhTyeknERRKFKwaDWcBX8h+zGKzGNgkLQkYUA9g0gW3LgjASL5tvLObzfnKaE4cpQwgeBKx1eQXgwaAfCaTQoFYVpuVGVI4C2VhWBTf1TxAKIUk2IpBFg+DEJGKBdBA3IeWYRh13-KBmD0Ph2GwgAJCB-WuIiEPHUjyNAt8IEIE0zVHAB2G8MD0E8QE+cCQBiLMIE0EhCLg7ikLIrx+MgITp1HKkGUyKSf0VYwNF6LA4DAp1-CqfJeh3QQWI9HAICiJE0EEAA1VYoCwbDdUlbAg2aVofAATkMyTpNkmz5AAOVC5E5iRIMkgs3JRzKSMgnlMRpjcJsdEYcslj8Dt-ESlpkvsoNMCJY0kRyRzyCg8QOEIfzcsECqEqShM03UScvBaCSBEheq4EaxY6DyZgxTtWbNyeXFut6kAqtaQRNFOGIXm7RFkSqFiQisN8PySOpUiPah+nUaTysq-q4zgbleTnBdGFaLxn2CwjWggX7vzWp7qu205miKCFsUOxIyWgLJtrtDAwCDMBNFDUqc3WzbkSwagdvrHatpTI9mzNA9CKKaQNRmEG+rBog7rSgQaLHJR4BakspE0Eqdjpx6YygY1ovBuqslIfgAdVLNBGBAHOYhVgCiqABFWdSjYF9OFp1bBZAEJhdFppqcLIMJ3BV6MK8GWBN5TRyGYDAWXpg2jakyQyFgJjGz+siSHI1NzuREJNwe5xFW4EVleNWApEDXwJgCZO-AAYlTwQamSepdXgClqC+k98wkCqs6unwAHEQXKMiEKswQcCwQ8rJUFRTRFCAKCUPgKBYEg1FqFIDGCCqnmAoD61zuB+jtGBZEb5vEFb9vO+7io+5UFMwwnjtBRn9RHrLofBChccU0w+em7QFuVHdahWC75R1+YfvLqHx79U0NN9Qpdg9EvxerccBKDFCWBCvcX4qDXqZQQ6dBDuTMCVIuh9B71ChDAUgsg37eEUE-CBJBHpj23p4Jykpa5z0EAAaisB2AAHPSDsVQ4hRA7NEeIh8Hw0VkKnbB+gOw4BgFANAfhJhBAKqwbgQokRYC0JZRO7IVC4F6NgDsJBmA13kJYEALFBGeSHBgjghQ8g4GUfWNRGjuryBUFxDsjABE0U0f4KI9j1zvmRH3NR4guIkWQhRHMVi34wFseonKWjc6+hgNebKwdGTZ1SBAIkmh4BTBAE4OUDBPBtHwEQUgEYqC0BkiAaq9p8BWFSUAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### @acme/compliance.prs

```promptscript
@meta {
  id: "@acme/compliance"
  syntax: "1.2.0"
}

@identity {
  """
  Ensure code meets ACME compliance requirements.
  We are SOC 2 Type II and GDPR compliant.
  """
}

@standards {
  soc2: [
    "Logging required with 1 year retention",
    "Tamper-proof audit logs",
    "Access control documented and reviewed quarterly",
    "Change management: documented, approved, tested"
  ]

  gdpr: [
    "Apply data minimization",
    "Enforce purpose limitation",
    "Consent management required",
    "Support right to erasure",
    "Enable data portability",
    "Breach notification within 72 hours"
  ]

  pci: [
    "Applies to payment services only",
    "Never store full PAN",
    "Encryption required"
  ]
}

@restrictions {
  - "Never process data beyond stated purpose"
  - "Never retain data longer than necessary"
  - "Always document data processing activities"
  - "Always provide data subject rights mechanisms"
  - "Never transfer data to non-approved regions"
}

@knowledge {
  """
  ## Compliance Resources

  - Compliance Portal: https://compliance.acme.com
  - Data Classification: https://wiki.acme.com/data-classification
  - Privacy Policy: https://acme.com/privacy

  ## Data Classification

  - **Public**: Marketing materials, public docs
  - **Internal**: Internal communications, non-sensitive
  - **Confidential**: Business data, customer info
  - **Restricted**: PII, financial data, credentials

  ## Regional Requirements

  - EU: GDPR compliance required
  - California: CCPA compliance required
  - Healthcare: HIPAA where applicable
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEhuGRnwD0LMlAgZWjGPLES4AT3YZCs+QEYKAJgoAGfawC+Ysd2mcsELEeEG5EH0g8UEAUVY4AFdqGEEWKTi+fjhBAEEAYQBZMPjmDS0dONiARyiIWL52OAoAgHU4jFjBAGUAeQzBG0EAFSM0OIBJQcFtKUEAcQARAAUAJTyC7Sxa0OCnV1Z3OAFWKSapVNFQuGZGG1lkAIl5ABlmAHMHiFYHwVLy2PGAdx8cQUsgiMMCa734XggbHkdGugR6pAG1AAtDRmMwwKMolIfIIoI84NDYfI0oxdHBUix2NRmFBBFIzlEqhxxmMwQA3CAwb4wcZlJocahQIyE0I3EAZHDaB5JbQYaVM2T0xiMrw8uijNCotlqwQcHY8pwSAC6blCDykNEuRJAaU1Qrp2CEJBeEGdAC9sJCtiAYaLAhEwMxqLpBGgYmhmHA4ppnQJvFCfdaMmwo+xBCRZfKvGCyhUDYm-fIWlFNUGsO8IA8cOWsMxBDBqBhorERRIxREMAAjWAOgShstd6A+YUFtuBABCsSU-1YzG8kEYnrYgl+uBeggA7N0cMwYgSQsbTRI0IwIFbCza7ZzUrXQxgjEzBFHqByyYI2ELW235AA5GDa6gn1rZowCiKBaRmNIfy-dsdGofp43ED48ykQ1BBNFxTW4WIdmoCBGEQo4AiRQI-wA0NqTJVJ9j7TsYCMNhxh2bAeVDcNIz0A9BBI39-wbMEBHXGihDxV5+NwbRBFYGAqKaEdiMCNIoG+e9qIZR9hIos54DgF43iUbwOW8eA0J4m1lNUrSOUSXshGiTsACsZPLPCqywVI+EYSVWAgOASH3BTePIrBG0iMB+M029Z1YJEME1altXGWJnhTDYsIAa1nb5YCkaV-DWIJCoCABiYrBGTJYikEOZ4F3YMTK2UISIq8hChDGYBygWRqywNA4EQFQ1HyVrtF0CglD4Ch1AUqZHXKqAm10hcl1YbqsF6-rBt+dKIHG5QYCm-IVGEpFGAW8kIGWxCFJmPC2SUPwOs0RgjDWjaBpUCaDvUFQaAge6XqPQRSsEWa+wyc6lvwlagZIgAqOGZiibt8IR2QsiadL+D09MWLwjAoDgdUwxRxg6TOAkmsEBHBnYBtWAJtHBFpgUGdpdQSCiHzF0I9VoqRVNdMMvQqYR5NWEgRJ2C0KAmfHKJdOk8lbPVZUdnyfiXkDBSEZq3D8OZJmZmGdVIAZnQZZV+IvghAnKZKsqapStnqpgXNKi8e2qbCABVWRpnmRYRqq5CvgUjICcuoMfIwWQMgySCg80Ubijdz4DSpgAJEEoFwRdYlkTPBkgtIVxwBtGivRduxFsV1hcEBnCNBgvHg-AiARSgaHoEAAN0th8EsRugA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### @acme/design-system.prs

The design system is a shared capability, so its skills are authored once in the
central registry and consumed by every frontend project:

```promptscript
@meta {
  id: "@acme/design-system"
  syntax: "1.5.0"
  team: "Design Systems"
}

@identity {
  """
  You build user interfaces with the @acme/ui design system.
  Consume components and tokens; never fork them.
  """
}

@skills {
  component-review: {
    description: "Review frontend changes against @acme/ui component and token contracts"
    allowedTools: ["Read", "Grep", "Bash"]
    content: """
      Review changed components and styles against the design system:

      1. Use @acme/ui components instead of new markup
      2. Style through @acme/design-tokens, never raw values
      3. Flag hardcoded colors, spacing, or font sizes
      4. Check accessibility: WCAG 2.1 AA, keyboard, focus order
      5. Report violations by severity with file and line
    """
  }

  token-migration: {
    description: "Migrate a package from raw styles to @acme/design-tokens"
    allowedTools: ["Read", "Grep", "Bash"]
    content: """
      Migrate one package at a time:

      1. List raw colors, spacing, and font sizes in the package
      2. Map each raw value to the nearest design token
      3. Replace raw values with token references
      4. Run visual regression tests
      5. Report values with no matching token as new-token proposals
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEhuGRnwD0U+BADmrALRwAnnA4l5YiQfYZCs+QEYKAVgoAGU+MEdSNkABEN2wQBlQ2M4NwBfMTFuaU4sCCx9YTM5EFM09wBNZgBXQQAjHOgpQRy4GGpJdgqwJXhBAHcEnA8cGEFFZRgVIsF1OC1xAyMYEgoUgGE2OBy+QRYyNji4QQxWEqxmAGtOOABuQVYYADcKwTBmai3W0fH3dIio1m44LegoFdF3BbQl9h1qCcIDAGrIvhIJP1GNQIGh4mxvAAlIEg87UNgcdbzHBrTT1DCaDAQVhGDpKVS9H5-LCrLGbHbiFjsahKLBhDIQ1ZQKDMBowKQAFWYzA+smQ8mRGCk8joqQA4oC0DLUgAhDBwHDyAC6KQkTMxWG8D3cnORx2BDWxuP582YiyO7BWaxKRn0sCdhOJpNw7X6g0Ew2MiCenIk9kEAFVymSuj0ILb7csqiMpYJmGBDqiSBgrjklSaIQAmChBRKwVronKaFqdVR+7Q6em7WVHU6VFmW44YKA5eC6iEAZhLADEoATBDjqFIWOoSiwebRZXBMIxiZpZZdzhiAxAAF59gsSAAsJYmbUY1yUjHgA3y0AS+lkAHUJgBBOWCYu2QSv1+ynb6PkzA5lIsoXIwZRplOFT9hITiCMivzUDS5oitgEDTAUSTlG2D6NM05zQO0zqCFAxIwP2DwcoIkSsCkTa6CQWgsvCrBgv2UIwnCGFsakACyzHYMRggrlsBLtGA6IkIIHYBmW9SbDGdb+LoDHsv23Y8nygrCqKgjiiAkrSiAsryAqMBKiZqrqpqIA6gW+pxEaaTUZyAmaCx7RLCJShiXiqw0kI8R8MGdGHoI4YADIQKSsnzpccBLiua6yiRFzsDu+4rMSNw+Re4mwZ+JZ8RgaCCDASgtLJXY9u0ik+pmObwDS9biAxhVDghFljteMkYJ23a9isTS4B42ycDJMBgBUnDXmE4UnghOTiOaMzdpNHk3jxHjNfNoaCPBiGXChg31CNLSsMwgjZlgjA4GuY0MqsKxHA0jbjeINDML8cDdntEJUSktHhCA4RagwcTUPo+BEKQ5AwFQtAmSAbYDGw+C2KDQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### @frontend/base.prs

```promptscript
@meta {
  id: "@frontend/base"
  syntax: "1.5.0"
  team: "Frontend Platform"
}

# In a multi-file setup, you would inherit and use:
@inherit @acme/base
@use @acme/security
@use @acme/compliance

@identity {
  """
  You are a frontend developer at ACME.

  ## Expertise

  - Modern JavaScript/TypeScript
  - React ecosystem
  - Web performance optimization
  - Accessibility (WCAG 2.1 AA)
  - Design systems
  """
}

@context {
  """
  ## Frontend Platform Stack

  - **Framework**: React 18
  - **Language**: TypeScript 5
  - **Build**: Vite 5
  - **Styling**: TailwindCSS + @acme/design-tokens
  - **State**: React Query + Zustand
  - **Testing**: Vitest + Testing Library + Playwright
  - **Components**: @acme/ui (shared design system)

  ## Architecture

  - Feature-based folder structure
  - Micro-frontends for large apps
  - Module federation for sharing
  - API client generation from OpenAPI

  ## Key Resources

  - Design System: https://design.acme.com
  - Component Library: https://ui.acme.com
  - Frontend Wiki: https://wiki.acme.com/frontend
  """
}

@standards {
  code: [
    "Use React 18+ framework",
    "TypeScript in strict mode",
    "Functional components with hooks and composition",
    "React Query for server state, Zustand for client",
    "TailwindCSS with @acme/design-tokens"
  ]

  performance: [
    "Initial bundle < 200KB gzipped",
    "Per-route code splitting",
    "LCP < 2.5s, FID < 100ms, CLS < 0.1"
  ]

  accessibility: [
    "WCAG 2.1 AA compliance",
    "Automated testing with axe-core",
    "Manual testing required for new features",
    "Support keyboard navigation and screen readers",
    "Ensure color contrast and focus management"
  ]

  testing: [
    "Unit tests with Vitest (80% coverage)",
    "Integration tests with Testing Library",
    "E2E tests with Playwright for happy paths"
  ]
}

@restrictions {
  - "Never use class components"
  - "Never use any type without documentation"
  - "Never ignore accessibility requirements"
  - "Never skip loading/error states"
  - "Never hardcode URLs or config values"
  - "Never use inline styles (use Tailwind)"
}

@shortcuts {
  "/component": """
    Create a new React component with:
    - TypeScript interface for props
    - Unit tests
    - Storybook story
    - Accessibility considerations
  """

  "/hook": "Create a custom React hook with tests"

  "/test": """
    Write tests using:
    - Vitest for unit tests
    - Testing Library for integration
    - Proper mocking patterns
  """

  "/a11y": "Review for accessibility issues"

  "/perf": "Review for performance issues"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEhuYamw6spAegBGGODHliJcAJ7sMhWfICMFAKwUADPvGCOpCyABiy9pymCAClDYYMzUJE4AvmJiAMSCAJLiQiQArlBYEAC0kLCCulgpaHSCRswpggDuZVB+EKw4MNQQWIIYaoIpuohi3HUNTS3cGIx8Wjp6rNydMIJDIzDquowpA0Y907PDoyxkUBBtjBM90pwZWEbCBnIg+jfOAJplrdQzQkoqvoJSMABuMFDMNCNVotACCAGEALIAUQo0WcMTi0MIQOoGV08IkmUEkOY32o4gAUhgfhgAMqMJpoLDqAAqRiBFKpWCu2IASjBhi0YCxjHAOOFnNiAOowTSCVEhMIHGaAjIkCAAL2wEDYrMEoMYhzgcAgmmgzQuAApheDQQBxQQAJgolg1oIAlOqACLwCAAc3EfIFcCut0i8O4LB8hBaomc-ruEkRgi8H3agWCoRIgjJAkYAGtMYJsQAqXNeUgwKrUDP52QcrmCSwADnV+YAMm13SkMO6YOXBPTGZSINTBDZ67mAEIpaBSTsANWaM0HQsE+bTRj2rHdndpGGgFTqUnBZLJggA1Jt5upvrrPZksMwM5xffPFwIOJ3K4wWgBFFKNC7HgBanQENQh1peAMlXKcZ35I8u1Aup3UEBs9WoDBqB-AIgiMComndHAWQfXNwWYMg2FOOBOzmUYx0EI04BwFCYD8c8PS9Ix+RgEgnVYK4Y1BahGBwGc3xWI55w8TkCheTJtF0PwQhqYF+WoFIhJedVIQgSlmGybxVCkOBBClQQgmodtWjQNB7yxHE8TSGYwAYxoVTYAzQjyOimlXdVQX8eJBEYPZTkEdtWEcjJnPeFMAHkgVYbz4mzGMAGkYAuDk4DKPj4GzbFXQvcQyVYgVZFwrALMQdQzzdT0KC2GAKB2dVCOIkL2AQpCUKMYqsFKuByvUMcavmeqiPVOMfHaYUIAzCAup6vrt2mwa+GGkh1HecapD9G5trEKIuMmfk2ikFC9MuZwWG+WRkCuCR5AAVV0QRXxaWtjyUIsSyzEA6Bu65uxgJk+xaOo8iwJo30EEg8T0b7fvkDwUlYN9VVYDAoD8oi0BI9h9O3XBBBwZgb30o6MeI3Uwq42HnFukBnsET9vxc6g8kaP4WcOjhin-Q72kM-yIFOeQfppv7Nygbc1D3A88ZwE9RiYy9r1vVhfSjQQAF1s0lZMZSuuGQESZp9nRzREakXIAB5rXsexEuHILFT7IFNupiRaf8RpMmUFIOAx748nIZowPdYWDYbcF-EEa2bRsOBig8eJnWj6tbZIePBHBBsD2t+xbScCQtf2iRhm1XV9T2c59dF+RTQta1bXtMmg5lMOa5AUFfaI7AGJcWDV0qZo5bMGBMhYVS3fd+RITaVt0Y4fk4MEF4AEcxxeWTXJCioDPE4S1ZF93rjJQosbRQRbyMTRmBOwRUZ+D0nKSdo4EpGBOGXzl8QPg3oVV4SMYAhZsGMGOgWikxCMsfSJA2htnYkLdWRcrgLxDtXI+91WDND7vyXGQ9BDThQdRGs9gACkGN2ZwKdJPWmiQODumQpTbBWBcH4xAovAeiFNDIVQm3dBIBoRWmhEwlhctEyYWwrhZmBMMDmQuJgXAasrhFz2j0F4ikNKU30uGKy8gAByvxgQbH8jofSOwsYtWYQXHM1x9Hsw6I9NoFxzhAkHrgMoLQpDMGWHwUwlMrHYj0QYlmzFQivC1PAcuBpzifzXhAF4PjLHqwCSAWxClppoCMjfKQcF1CNGUBzJ8WUkk2KCdI6gUgLozDumyBs+lXLBkgPBUkUAvyKPnIEuxGw6grhmPyZc8BqIbA3FuHcVDdqBloqELAyxmFnVpuoMx2MWRIGuP6UW4IXg91aHfYsT1OQQ0WRY1xOBuii2xP9QG-Y6gcGoGAYYdlXI0EBJZd22I7qYJaCgl5Vk0yhCvkTDMoM-m-WxJqMueookXGDLqfET8XmRmzPIdQhMbzyHcBs8Srw-IASInsqsKLAWy2EU4La6gUFotWTtUWwoBgzC+fYuCpyj7YgIaBKRiMsFfJBTBdh8FOHcIuIZa5MB6FP25f4ZQqJIZeOmgPeRNzVZbTWaSjAlhLBrBWfIDkD9dmGVLhEiFlcLgQB1K0klEYQDqElBSrVvxBY70MjraUSMZgmrgGau4EQQARDoOgbAeBEAKFqmMXQVBaDfSYPGLA+A4gn3MgFPw6UXANEEEQUg5AZhKVVgTRodVBC6OYC0TA59mBgGTTMTx3jThP2KKTVghbtmbPRpgTMcC4STD4AIOZkgZDXAogsaSMMrjGFMOYa41gABsDgrEKkIHUWQYMvzjIOoBY65StFXEqfrEAiZDiE3kgUo6J15BFwkCgxlghro7qCHu5gB7QZHvKSe5d3A1Fgw0SjDd7Tr33P3fiT+6jkZqk9d631IB5EBqDaeJYKxDRhvoJG8a0bA2xtPgmvIzBy2puILsTNiN9L9DzQWotKEWilqw5WlICSa2tHaPW8Bn80YSmGBmNtPRO1CG0T29w-bFg8lg+cKxI6BBjqsBQKdjh1azvnS4JSEw9rcF5mu06XGt2XvkLumAf6FKruPSAU9TCL1Xs09pw9ag9PKNUaBcGmju3JJM3e-9b6bMo0iKBv1uAeDBrMXsGU8GI0gNODG1MaHBaJsw7gGYabcPL3wzml4FB80NuLWRstkWvheKo9Wymta6MNqEE25jrb2ztt4PwTjVxpA8e85jXzLqhMmBE+4Sd06pMQDnawBdcmX1KZOl+iQanjM3q045nTj7XYGfPaubdDn729affpl9zmP1sH69YjTw3TMAffUBqmu1vUawYKcVC+BosZv8wwdmuo2D4EsN6oAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

## Project Configuration

### Example Project

```promptscript
# checkout-app/promptscript/project.prs
@meta {
  id: "checkout-app"
  syntax: "1.5.0"
}

# In a multi-file setup, you would inherit from frontend base:
@inherit @frontend/base

# Pull shared design-system skills into this project:
@use @acme/design-system

@context {
  project: "Checkout Application"
  repository: "github.com/acme/checkout-app"
  team: "Commerce"
  productOwner: "Jane Smith"
  techLead: "John Doe"

  """
  ## Overview

  Multi-step checkout flow for ACME e-commerce platform.
  Handles cart review, shipping, payment, and confirmation.

  ## Key Integrations

  - Payment: Stripe Elements
  - Shipping: ShipEngine API
  - Tax: Avalara
  - Analytics: Segment + Mixpanel

  ## Architecture

  - Micro-frontend (Module Federation)
  - Shared shell: @acme/commerce-shell
  - Feature flags: LaunchDarkly
  """
}

@extend standards {
  payment: {
    provider: "Stripe"
    pciCompliance: true
    neverStoreCardData: true
  }
}

@knowledge {
  """
  ## API Endpoints

  ### Cart Service (cart.acme.com)
  - GET /cart - Get current cart
  - PUT /cart/items/:id - Update item
  - DELETE /cart/items/:id - Remove item

  ### Checkout Service (checkout.acme.com)
  - POST /checkout/start - Initialize checkout
  - PUT /checkout/:id/shipping - Set shipping
  - PUT /checkout/:id/payment - Process payment
  - POST /checkout/:id/complete - Complete order

  ## Feature Flags

  - checkout-apple-pay: Apple Pay integration
  - checkout-express: One-click checkout
  - checkout-affirm: Affirm financing

  ## Error Codes

  - CART_EMPTY: Cart has no items
  - SHIPPING_UNAVAILABLE: Cannot ship to address
  - PAYMENT_DECLINED: Payment failed
  - INVENTORY_ERROR: Item out of stock
  """
}

@shortcuts {
  "/checkout-flow": "Help with checkout flow implementation"
  "/payment": "Help with Stripe payment integration"
  "/shipping": "Help with shipping calculation"
  "/cart": "Help with cart management"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEjOGIwDWzAK5YAtBjRoA9DWZkscRtQhosC6swBWQrFVoAdVgAESMLBl7BTvXhAAmiXsaaCR4qTLTv7vHAAnuwYhK7uAIwUAKwUAAz+rAC+pqZ8AJKsvDYkYlBYEJKQsIFWYmh0vEHivADu4lBOjqyC6li8YDoknTrsnM0ARhhwMIimZhCtMO28Zl1sHKxOcsOjaax8AAr5UIE4GNQwzU7wEADmrJLBcBw9cMLQUHAtWMy8uBAvivqMWOPmMSjOYYRiWOSnOAXK43O4bMwsfqEDp2bK8H4GCIgADCnlEEl4AEFZFAIIxsBA2EkHEc0MwoW9qEEsecILgxIMKCwSHJQeCBEJ8T5ZNSPjBSFjsUpLNRGDBRYonGI-gB5OqsGZYgBSGA1vAAyiQ2ThRRwBAAZcUuNwgLXMHDZAAizHlIA2Dn8brdaO4fBVADcZv6IDA6u7eABZfKFa4cND8PHeTpQZh1TrMahE7ERgCivBgkm5Mrl6Kg2DAGZIFACAAldU5YC9ydQOkdg6GqnAcBo0FNzlVMEFLOwqvX+GxINQSBS2NXWAFfbwANIwIK8LIcc7UGesODhyS8LYYIecf4GrDqNAwXg52DDlQBA-67uyPuuZ8aHOsVl6wlbDKPrwAAqYSuIS-oYGW26AYSrCQUEhSMHA74wOc968AA1JGECEJgGpQOGi6ErK3ZmlgYhHPu2FqMwxR9EszQABQRswSqlAAYscMw7gAlIBz6HMc+wwFAUCuGYfIwHIRYzHK1yCKJgGcdgFHXmAZbnMhvDmhgYisAIjqHMIUBBAEnpJKk87mEQDGBNYyyHE4Lyog4g73q4LkOOiOjBqc1BYvqF4aK6ASuYwEBSmQpK6nKrgXmI8pog4GqBtQgUZjA2KOYZ1hxdQCUBJZlkTMIrCprATjnNennmd6DhEf+N7LHSUwPlZ9WLllLYGkGZLXoxzaGJJXJKHxaIHgA4jmQG8NJhwdJNVj8BRRzsPw82AVsACqM1zS2chsjAJBwHIiDOLwB5bWgTjYNeh0kIBjo5ua015ntWj3SdZ3NAeABKR3MIGjhwu1vC+nwuKCkm+q9SWA2JhIFDDdyY0OAeWwqvqu0Cl4EhyLc80XeurBshAkEQAAXteONCptO2zTT3inc4+Mvr235EzDHRdj2fZ09jCNaN9CjHuh6M6HKcDfKLp6bZjAtQ3jwvcuQVjXgekWqxwvAZn5hF8Mp5FHLw7EaXuoMHozEjSCSBaDmBtuHseryoduhRUuNCaK1IRA0PAWkqhqhakiIXu41ggFWz4YCTiQYExxAU6dFMMV86Di45tQOiZlKkJUdihK-UBAD6OYRlsQEAJquF1HQHC8ZXA0d5towaNYZFs-4AHITcXW1d4SABqhIZOahIAEIvTXupldzL4fO8GBOE4RxS5thKV7mXcl092LmhkXc5o6rhHiea1gBg0DHIBB+Dzm28qr9lel79v2P64GR3DrBLMGAdnMCIMyXoLLwi7BmLAjAJDOSAdJQWxQUxhiQDaGsIl4x1GNGHIUyZUyOCikdU8O5RTuBFmfCOSD3AoKgGgjBgVLzXjcqeF2W5CF1RtKzXm353BYkodQ3A+wOHnHWlASBZZ3bzlYcQwaXDkGoPqBgwavBpxwSqveCyIBkh0HQNgPAiAQDzHogMVYIwYBGHoEwRYp4eAGgqOQEMzQ4DvFwNeIgpBVa8HyruXgbQTG8C7swDomBuq-w+IIXgTgAFiHvDuUcyxeCzxyO48UexMAiAwFVOcFgrA2E8s4LE+iLHLCMesVhwRQjhBtNEAAbAkUURpCBTDygVFIEwCYOWoE5WwAQWCnFcMgdwWwyxyhwMwJoMw7L1kcu4AAugEDgtw3y8D6SAAZoIYDDNGZmVpN12nTNMJZMwq8gp-EpJ4zyB5+mDLWSMvyiTbjqGOVSb0yR1GaJAJgXA+AJJgikpCaE1wgi3COqYkADBERLCwFY-UNjSRCQcSE5xxA8HuL0i8bxFBfH+PRITYJTiwkRKiWImJzR4k2COJBLFqT0kTEsNYTpaJck2i+eCX5lx-mAoeiUkI1hylRAoNUxIrC6kNI+PlRK+ytmOWgWibpYxFkXNWesm5EqdkgBmWiOZhRvy9PlUM65YzlVOF2c08whz7liKla3HVVyNm3KOWItRyQpkMFPEyfALi8HAoYKlKEbB8CRHUUAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The single `@use @acme/design-system` line is the whole project-level usage. It
composes the shared `component-review` and `token-migration` skills into
`checkout-app`. Projects receive a Design Systems update only after refreshing
their reviewed registry pin and recompiling; compilation alone keeps the cached
or lockfile-pinned revision. See [Updating Dependencies](../guides/registry.md#updating-dependencies)
for the scoped `prs update` workflow. Agents in consuming projects can then
reference the skills by name without re-authoring them per repository.

### Project Config

```yaml
# checkout-app/promptscript.yaml
id: checkout-app
syntax: '1.4.0'

input:
  entry: .promptscript/project.prs

registry:
  git:
    url: https://github.com/acme/promptscript-registry.git
    auth:
      type: token
      tokenEnvVar: GITHUB_TOKEN

targets:
  - github:
      output: .github/copilot-instructions.md
  - claude:
      output: CLAUDE.md
  - cursor:
      output: .cursor/rules/project.mdc
      version: full

validation:
  rules:
    require-knowledge: warning

watch:
  debounce: 300
```

## Governance

### CODEOWNERS

```
# Registry CODEOWNERS
* @acme/platform-team

# Organization base requires security review
@acme/base.prs @acme/security-team @acme/platform-team
@acme/security.prs @acme/security-team
@acme/compliance.prs @acme/compliance-team @acme/legal

# Team bases require team lead approval
@frontend/ @acme/frontend-leads
@backend/ @acme/backend-leads
@mobile/ @acme/mobile-leads
```

### PR Template

```markdown
## PromptScript Registry Change

### Type

- [ ] Organization policy update
- [ ] Team configuration update
- [ ] New fragment
- [ ] Bug fix

### Breaking Change?

- [ ] Yes - includes migration guide
- [ ] No

### Checklist

- [ ] Updated version in @meta
- [ ] Added CHANGELOG entry
- [ ] Tested with sample project
- [ ] Notified affected teams
```

## CI/CD

### Registry CI

```yaml
# .github/workflows/registry-ci.yml
name: Registry CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '24'

      - name: Install PromptScript
        run: npm install -g @promptscript/cli@2

      - name: Validate all files
        run: |
          for file in $(find . -name "*.prs"); do
            echo "Validating $file..."
            prs validate "$file" --strict
          done

      - name: Check for circular dependencies
        run: ./scripts/check-circular-deps.sh

  test-projects:
    runs-on: ubuntu-latest
    needs: validate
    strategy:
      matrix:
        project: [sample-frontend, sample-backend, sample-mobile]
    steps:
      - uses: actions/checkout@v4

      - uses: actions/checkout@v4
        with:
          repository: acme/${{ matrix.project }}
          path: test-project

      - name: Install PromptScript
        run: npm install -g @promptscript/cli@2

      - name: Compile test project
        working-directory: test-project
        run: prs compile
        env:
          PROMPTSCRIPT_REGISTRY: ${{ github.workspace }}
```

### Project CI

```yaml
# Project .github/workflows/promptscript.yml
name: PromptScript

on:
  push:
    paths:
      - 'promptscript/**'
      - 'promptscript.yaml'
  pull_request:
    paths:
      - 'promptscript/**'
      - 'promptscript.yaml'

jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '24'

      - name: Install PromptScript
        run: npm install -g @promptscript/cli@2

      - name: Validate
        run: prs validate --strict
        env:
          GITHUB_TOKEN: ${{ secrets.REGISTRY_TOKEN }}

      - name: Ensure compiled files are up to date
        run: |
          prs compile
          if ! git diff --exit-code; then
            echo "::error::Generated files are out of date"
            echo "Run 'prs compile' and commit the changes"
            exit 1
          fi
        env:
          GITHUB_TOKEN: ${{ secrets.REGISTRY_TOKEN }}
```

## Metrics & Monitoring

### Adoption Dashboard

Track across the organization:

```yaml
# metrics-config.yaml
metrics:
  - name: projects_with_promptscript
    query: count(repos with promptscript.yaml)

  - name: registry_update_frequency
    query: commits per week to registry

  - name: validation_error_rate
    query: CI failures due to promptscript validation

  - name: average_inheritance_depth
    query: avg(@inherit chain length)
```

## Best Practices Summary

:::tip[Organization Base]
Keep `@acme/base` focused on universal policies that apply everywhere.
:::

:::tip[Security Integration]
Always `@use @acme/security` in team bases, never skip security.
:::

:::tip[Version Management]
Tag registry releases and pin versions in production projects.
:::

:::caution[Breaking Changes]
Major version bumps require migration guides and team notification.
:::

:::caution[Review Process]
All registry changes need appropriate CODEOWNER approval.
:::

## Rollout Timeline

| Phase          | Duration | Goals                          |
| -------------- | -------- | ------------------------------ |
| Pilot          | 4 weeks  | 3 teams, feedback collection   |
| Team Rollout   | 8 weeks  | All teams onboarded            |
| Mandatory      | Ongoing  | Required for new projects      |
| Full Migration | 6 months | All existing projects migrated |
