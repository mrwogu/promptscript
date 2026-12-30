---
title: Git Registry
description: Use a Git repository as a PromptScript registry to share base configs, skills, and guards across projects and teams.
---

# Git Registry

This example shows how to use a Git repository as a PromptScript registry for sharing configurations across teams.

## Use Cases

- **Central registry** - Share organization-wide standards via Git
- **Version control** - Pin to specific versions using Git tags
- **Access control** - Use GitHub/GitLab permissions for registry access
- **CI/CD integration** - Automatic updates on registry changes

## Basic Setup

### Public Repository

```yaml
# promptscript.yaml
id: my-project
syntax: '1.4.0'

input:
  entry: .promptscript/project.prs

registry:
  git:
    url: https://github.com/your-org/promptscript-registry.git
    ref: main

targets:
  - github
  - claude
```

### Private Repository with Token

```yaml
# promptscript.yaml
id: my-project
syntax: '1.4.0'

input:
  entry: .promptscript/project.prs

registry:
  git:
    url: https://github.com/your-org/private-registry.git
    ref: main
    auth:
      type: token
      tokenEnvVar: GITHUB_TOKEN
  cache:
    enabled: true
    ttl: 3600000 # 1 hour in milliseconds

targets:
  - github
  - claude
```

### SSH Authentication

```yaml
# promptscript.yaml
id: my-project
syntax: '1.4.0'

input:
  entry: .promptscript/project.prs

registry:
  git:
    url: git@github.com:your-org/private-registry.git
    ref: main
    auth:
      type: ssh
      sshKeyPath: ~/.ssh/id_ed25519

targets:
  - github
  - claude
```

`sshKeyPath` is optional. Without it, SSH uses your agent and `~/.ssh/config`. With it, SSH runs
with `IdentitiesOnly=yes`: it offers this key and the keys named by `IdentityFile` in
`~/.ssh/config`, but no other key of the agent.

## Self-Hosted Git Servers

PromptScript works with **any Git server**, not just GitHub. This includes self-hosted GitLab, Gitea, Bitbucket Server, Azure DevOps, and other Git-compatible servers.

### Self-Hosted GitLab

```yaml
# promptscript.yaml
id: my-project
syntax: '1.4.0'

input:
  entry: .promptscript/project.prs

registry:
  git:
    url: https://gitlab.your-company.com/org/promptscript-registry.git
    ref: main
    auth:
      type: token
      tokenEnvVar: GITLAB_TOKEN # Use any env var name you prefer

targets:
  - github
  - claude
```

```bash
# Set your GitLab Personal Access Token (requires read_repository scope)
export GITLAB_TOKEN="glpat-xxxxxxxxxxxxxxxxxxxx"
prs pull
```

### Self-Hosted GitLab with SSH

```yaml
registry:
  git:
    url: git@gitlab.your-company.com:org/promptscript-registry.git
    ref: main
    auth:
      type: ssh
      sshKeyPath: ~/.ssh/id_ed25519
```

### Gitea / Forgejo

```yaml
registry:
  git:
    url: https://gitea.your-company.com/org/promptscript-registry.git
    ref: main
    auth:
      type: token
      tokenEnvVar: GITEA_TOKEN
```

### Bitbucket Server (Self-Hosted)

```yaml
registry:
  git:
    url: https://bitbucket.your-company.com/scm/org/promptscript-registry.git
    ref: main
    auth:
      type: token
      tokenEnvVar: BITBUCKET_TOKEN
```

### Azure DevOps Server

```yaml
registry:
  git:
    url: https://dev.your-company.com/org/project/_git/promptscript-registry
    ref: main
    auth:
      type: token
      tokenEnvVar: AZURE_DEVOPS_TOKEN
```

### Token Types by Provider

| Provider         | Token Type            | Required Scope    |
| ---------------- | --------------------- | ----------------- |
| GitLab           | Personal Access Token | `read_repository` |
| GitLab           | Project Access Token  | `read_repository` |
| GitLab           | Deploy Token          | `read_repository` |
| Gitea            | Access Token          | `read:repository` |
| Bitbucket Server | HTTP Access Token     | Repository read   |
| Azure DevOps     | Personal Access Token | Code (Read)       |

:::note[Self-hosted servers]
A project may send a token to github.com, gitlab.com, bitbucket.org and dev.azure.com. For your own
server, each user adds the host once to `~/.promptscript/config.yaml`:

```yaml
trustedRegistryHosts:
  - https://gitlab.your-company.com
```

In CI set `PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS=https://gitlab.your-company.com`. See
[trusted hosts](../reference/config.md#registry).
:::

:::tip[Environment Variable Naming]
The `tokenEnvVar` field accepts any environment variable name. Use a name that makes sense for your organization, such as `REGISTRY_TOKEN`, `GITLAB_TOKEN`, or `GIT_REGISTRY_PAT`.
:::

## Version Pinning

### Pin to Specific Tag

```yaml
registry:
  git:
    url: https://github.com/your-org/promptscript-registry.git
    ref: v1.2.0 # Pin to release v1.2.0
```

### Pin in .prs Files

You can also pin specific imports to versions:

```promptscript
@meta {
  id: "my-project"
  syntax: "1.0.0"
}

# Pin to specific version (in a multi-file setup):
@inherit @company/base@1.0.0

# Use latest from configured ref:
@use @company/security as sec
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgSATwC0NZgCsYjLPLES4i9hkKz5ARgoAGK7tYBfMWIDEggAoRxWZoLhotESEZBADcYWgg2QQAKD0EhEgBXKCwIZUhYH34EtABKRDFuDxwwiCxBbhYyDFZFAHoAIww4GG4La0tHVhcAVWbBKGx4MrBqZhJBFlZIAHME6hgpQXmwfNZuBL6Kscwa2ubGOdLFOLhMxhA7OnRsPEQQLardxuaqWhAGSY4uO5cAZWzyBAFj5vLgYIIiKRyODqAlWKdivMKIIAHLMMqYahlZhgQRgwRSZgHPhGFJsOhxViLVjouJLGAYKCCTCMADWGGmMAoBT4AmEekkMjk90qOzqzxabRsIAFBiMJmFFgAbNKBSQIIQPLIsLCYGIHGs4AIqRhqFJTqJxBNmFIYLJkPJXANGDAcMwoLbqD5jVJTVJ5ABdAUcI0eab2x3O13uz3e6q+s2B-UFeZG6gQbQReH8q3KYVOjAut0esL0tMZsmsWx2C5XECYXA8UXVOr7Q5YRSvehMNhfLD4P4AqBAxZwUHFCHEMgZWHZxFc1G0zHY3H4wnEzgCSsU+OCGllITzRnMwvszncta8oSWiTSUwi7YtvZaduKWz6QwCBXmCgqjoyq11U1VhtV1ZNDR9P0LQFFhbQjEACyLGNSyNeM-STK0QxSVhw0EB0EKjYtY1Qk1ExAIN7BTIZ00zNhoNzfNCOQr1Ux1Css2rC4AwYTdqEUfBIWnLkaG7UJwjYfAzAuIA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

## Repository Structure

Recommended structure for a Git registry:

```
promptscript-registry/
├── README.md
├── CHANGELOG.md
├── @org/
│   ├── base.prs           # Organization base
│   ├── security.prs       # Security policies
│   └── compliance.prs     # Compliance rules
├── @teams/
│   ├── frontend.prs       # Frontend team config
│   ├── backend.prs        # Backend team config
│   └── mobile.prs         # Mobile team config
└── @fragments/
    ├── testing.prs        # Reusable testing rules
    └── documentation.prs  # Documentation standards
```

## CLI Commands

### Pull from Registry

```bash
# Pull using default branch from config
prs pull

# Pull from specific branch
prs pull --branch develop

# Pull from specific tag
prs pull --tag v1.0.0

# Pull from specific commit
prs pull --commit abc123def

# Force refresh (ignore cache)
prs pull --refresh

# Preview without pulling
prs pull --dry-run
```

## CI/CD Integration

### GitHub Actions

```yaml
# .github/workflows/promptscript.yml
name: PromptScript CI

on:
  push:
    paths:
      - '.promptscript/**'
      - 'promptscript.yaml'

jobs:
  compile:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '24'

      - name: Install PromptScript
        run: npm install -g @promptscript/cli@2

      - name: Pull registry updates
        run: prs pull
        env:
          GITHUB_TOKEN: ${{ secrets.REGISTRY_TOKEN }}

      - name: Compile
        run: prs compile

      - name: Check for changes
        run: |
          git diff --exit-code || {
            echo "::error::Compiled files changed. Run 'prs compile' locally."
            exit 1
          }
```

### GitLab CI

```yaml
# .gitlab-ci.yml
promptscript:
  image: node:22
  script:
    - npm install -g @promptscript/cli@2
    - prs pull
    - prs compile
    - git diff --exit-code
  variables:
    # Use GITLAB_TOKEN for GitLab registries, or match your tokenEnvVar config
    GITLAB_TOKEN: $REGISTRY_TOKEN
  only:
    changes:
      - .promptscript/**/*
      - promptscript.yaml
```

:::note[Self-Hosted GitLab CI]
For self-hosted GitLab, you can use the built-in `CI_JOB_TOKEN` for repositories within the same GitLab instance:
:::

    ```yaml
    variables:
      GITLAB_TOKEN: $CI_JOB_TOKEN
    ```

    For cross-instance access, use a Project Access Token or Deploy Token stored in CI/CD variables.

## Complete Example

### Registry Files

**@org/base.prs**

```promptscript
@meta {
  id: "@org/base"
  syntax: "1.0.0"
  org: "ACME Corp"
}

@identity {
  """
  You are an AI assistant at ACME Corp.
  Follow our coding standards and best practices.
  """
}

@standards {
  code: [
    "Code review required for all changes",
    "Tests required for all code"
  ]
  git: [
    "Use conventional commits format"
  ]
}

@restrictions {
  - "Never commit secrets"
  - "Always follow security policies"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEhuzagHMA9ACMMcGPLES4AT3YZCs+QEYKABmu7xgpcrMgAggGEAsgFFBbpWjsAXzExbmlOLAgsA2E9ORBdBPsATWYAV0EMahhM8RcASUy4OAg4AXZMrEF3b19-CjiAMWYoKGYAdwc06kEWKQhWZUEyjFYpLKk4XKlBdXgqmgxGSMZ4BvtEoJDWbhGxianRez6YWWQ4iXk-KRzsgDcIGE7sgEc0iGyZsCVM1t6cUbKeDyOgXeIAFXmU1e70+gm+PQwfxOdgkAF04soomcwfIAKraXpsO4RCBsJFEkgkKJTBEkbCowQY1jBVihbJlagQZZk1iHOIAWniADkYCSeiwqVFhjBGNksHBGUL5C4oO0MAZaS02p1tIxulEYmgWtzHoqkoEQIE0QwItQDPgiKRyDAqLQQAxxSU2PhzFagA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

**@teams/frontend.prs**

```promptscript
@meta {
  id: "@teams/frontend"
  syntax: "1.0.0"
}

# In a multi-file setup, you would inherit:
@inherit @org/base

@identity {
  """
  You are a frontend development expert.
  Expertise: React, TypeScript, TailwindCSS
  """
}

@context {
  framework: "React 18"
  language: "TypeScript 5"
  styling: "TailwindCSS"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEhuHUnAD0Yamw6sp8sRLgBPdhkKz5ARgoAGa7tYBfMWIDEggJLihJAK5QsEAFpIWEE4fm80OkEDZm9BAHdYqClJVhwYaggsRDFuCDSMrMFuZmoAcxUAIwwwp1Y8qU5-LANhPTkQXU7xQQBNWMEMahhBwXVNThTGgDcYKGY0PnZBIjQMrAp2gFFCNep-MNkAJRgMRiwogBUDNYBlRky0C8FLjGh4-KkAYVvb9q67I5WLkWOwiFg2j11KQYIlqABrMwgE5nCHmAAcdgkUAwrDK3gwZRgSOudweECeggArFjQi0oPkyiS3lAPtofn9uvYQPY6OhsHhEApShVqmEqLQQAxQVosPhXLcIuQIDAUnBmIJcCMiKRyCNqN5WHBBOlhhRBAA5ZgQzD7QTMMCa9KCKTMRjeJYCfxsKK4lKsa2jYYYKCCTCMeGEmCbep8ASQiTSJElcpVGowWmGYymDqWABstm6EhIEEI+VkWANGYcuTgAm0QykxtEPRYjVkyHkAAUcYwYDhmMkMnS-Y35ABddocOuMjvd3v9weNagjhvUHQgSc1+rDOuZc4QNjN9oBDo9s6Locr3eViAHtiAnnjhhNagGfA6siUGj0ECzWiHqw+DmDyQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Project Configuration

**promptscript.yaml**

```yaml
id: customer-portal
syntax: '1.4.0'

inherit: '@teams/frontend'

input:
  entry: .promptscript/project.prs

registry:
  git:
    url: https://github.com/acme/promptscript-registry.git
    ref: v1.0.0
    auth:
      type: token
      tokenEnvVar: GITHUB_TOKEN
  cache:
    enabled: true
    ttl: 3600000

targets:
  - github
  - claude
  - cursor
```

**.promptscript/project.prs**

```promptscript
@meta {
  id: "customer-portal"
  syntax: "1.0.0"
}

# In a multi-file setup, you would inherit:
@inherit @teams/frontend@1.0.0

@context {
  project: "Customer Portal"

  """
  Self-service portal for ACME customers.
  Features: account management, orders, support.
  """
}

@shortcuts {
  "/portal": "Work on portal features"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJFMArnCzM+1ALRpm1AVHliJcAJ7sMhWfICMFAAy39rAL5ixAYkEBJcUJIKoWCHVIWEE4fgU0OkEjZgVBAHdYqClJVhwYaggsRDFuCDSMrMFuDlI4AHowajYOViluazsbF1ZuFnYiLGEDQRpmACsYRmy5EABhJRU1QQAFbV0HHv0QBwkAZRgoMHUw6gA3CEYYXvmMKEEwbUEAQTGAWQBRQUZJ1Qy4Ch6AMRhsBWp4LIMIwWAp2IISBhWBgAOYwPjsKLaKTvKJwCJaHSfcSjZZiZysXJwHDzF5YODdHHycqYhZIUYAdW0AGtBGwTjozhdflh-vAHI4QI46OhsHhECASr8SBUqjVOFIqLQQAx2rUsPh3GsMVAIDAUnBmIJcMciKRyMdqGCKekARRBAA5ZhdTA6NlgY3pQRSZgvBECAJsKJQlKsZ2CIQArmYRjM2EwbG8fhCUQ46QWSWlGWVaodOoNWz2FY44ymcyjawANiLPRIEEI+VkWCtMHxRIEdQw1CkFNTEhYKNkyHkMygwJgJOSGVCHakXak8gAuj0OMp8jChyOx0dJyjqDOQ-Ol23WgDlJlhhA2L2eupRqPx7vp2fm4dA4Ti4LHIuGJxm0Z8DNMhKBoegQD2d4r1YfBLCFIA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

## Alias-Based Import Workflow

### 1. Configure Aliases

Add aliases to `promptscript.yaml` once:

```yaml
# promptscript.yaml
id: customer-portal
syntax: '1.4.0'

registries:
  '@company': github.com/acme/promptscript-base
  '@team': github.com/acme/team-frontend

registry:
  git:
    url: https://github.com/acme/promptscript-base.git
    ref: main
    auth:
      type: token
      tokenEnvVar: GITHUB_TOKEN

targets:
  - github
  - claude
```

### 2. Use Aliases in .prs Files

```promptscript
@meta {
  id: "customer-portal"
  syntax: "1.0.0"
}

# Inherit from company base — resolves to github.com/acme/promptscript-base/base.prs
@inherit @company/base

# Team-specific standards
@use @team/stacks/react

# Pin to a specific release
@use @company/security@2.0.0
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJFMArnCzM+1ALRpm1AVHliJcAJ7sMhWfICMFAAy39rAL5ixAYkEBJVjhjUIWQTBqVUEWMgxWI0EAIww4GEFAFAJBanhmKAA3eEEVQQBzfxwFaIowgHoMRj4ymlU0LDhGP3r1WPiytpgqWjFuCG9ff0FuMMxIjriYF1Z3ABUYUnU4NBhGCEhGQWUIqQxqKThepQTuDlIy7cYAazgy1MqsafcABX6c5kEhZdX1iE3U2CTI7xYajCJGC6rBR+LBGbgAJlsthAjjo6GweEQIBGdXBE3i3XoTDYHC4WPcAGUFGhyBAYFIth9cAkiKRyAlqApWHBBD5UhRBAA5ZgBTA6QTMMA5HyCKTMRgKPimLAQNh0T6sBmsEWfFILKCCTDXDB5Lq9PgCYQGSQyOTYsHjToOQwmATmO3WABs9hA1pIEEI-VkWE5UycvW2mr2Byt4lCzCkMFkyHkzyglRgOHSieoWwEUf28gAutaOMp+nlk6n04xM9nfHmdtHi2JnKxuKllH5GCq2DzRHH1Ha0xms1Ac3qu39e6wHI4UWiQJhcDwziQLgJrrd7j3CSAGCx2JwsPhKdTafTGdKWcQyLAUlyeXyukKdWKApLr7L5Yrj9hVaw6o7II2oBEI9wGkaVwmma7YWkIA4SNIFjYmuG6VDcdwLD2zpbK6ZgoV6Pp+gGQY5KGrYRvmuz7P21osImVYgCOtZjhOkY0VILZxmWKqsJWggpsxNZ1uODYcc2IAluG7adiG04AXRg7DiJbENnJ3YznOC7oiuWI4uE4zxAqMJGHuB4ksep6CFSNJQHSDJwEyMqsneHKPryvgvsKop7B+UrMt+CpKgIM5AZqIE6uB+qGhhMEUOa-AIdayF2gZYwQsZ0L+HCiJ2DYuHGKY7pWBQ3oFb6cb+oGrDBhRMncBJtGxhIDFJoJ1ajvWuZNVxUmlvAfECUJLGiex1GSdJbYdoNmmKS1ghDp1rHdZO8k9gB2mOEWDDHtQRj4K57LmSAWS0AB+CWCiQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### 3. Compile

```bash
prs compile
```

PromptScript expands `@company` to `github.com/acme/promptscript-base`, clones (or uses cache), resolves the file path, and compiles.

---

## URL Import Example

URL imports work without any alias configuration:

```promptscript
@meta {
  id: "my-project"
  syntax: "1.0.0"
}

# Direct URL import — no alias needed
@use github.com/acme/shared-standards/fragments/security

# Open-source skill auto-discovered from SKILL.md
@use github.com/some-org/claude-skills/skills/tdd-workflow

# Versioned URL import
@use github.com/acme/shared-standards/stacks/typescript@1.0.0
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgSATwC0NZgCsYjLPLES4i9hkKz5ARgoAGK7tYBfMWIDEggCIRqWrIICqAJQAZSTJmam9AFAJBVmZBDCgIDDgomBgpVLFuAFc4GEEAcwhcTIAjChYSAHoMRj4KuBwMTyllOAFWKUapOAqwagw8vnZunMZM6kLFR1YXAHk0ThbmMcZcuABraChYzKxmZSkIOBYANxgmwV7mEkEAZQBpAEkAgIoSKQzs3IKi0vK6q5gylCeQqjCgGEyaRaGygUGGMLhFSwUmaAHdQmswFBmKipi4AGpnOAQNipXyBYJoUI6VhZHL5Qo4EplK5VGowOoNJotNodahdOoCRhrbpYRTzI7jNBYbgWayWEB2OjobB4RAgb5M36s6q1eqNVI8jDtTrdXr9QZYYZaMYTKi0EAMFjsThYfAuG6ZNDkCBkuAxXC5Iikci5aiZVhJHBnGAUQQAOWY3kwYUEzDAgkDgikzFGluwJNYdFi7SiSdigk8cUEmGF-VjGT4AmEekkMjkGsZzL+uo5+u5rWNfIF5oGruto3GYts+kMAhMHYsADYbCBWyQIIQIKxZFhwzAxA5aYOTfykqJxIIWGlZMh5AAFcErHDMKBpaiCE-D+QAXVbHFabc8lvB8nxgF83zOT9eU6X9DwyTxWnGbRC3PVtlA7R9qnA1930reA9wgFC2FsOxFWVEBMFwfBNW7Vl-T4IFqBBMEIShdZNnhTikRRZR0WoTFsVRe16CYNgOC4dUPS9H0-QDaNBGDMhYErCMoxjONE2TRpvHTTMFJzPNXQLNhiyHMtvCEKstlrNZ6woRt+CEC8JGkUxOx+FlKgYwFgVBcFIUBDjYS4kKeLRDEsRxGdPznYx3OXVd103bdd33eDjxgs8W0va8YBAkAsOfXCoK-WCQD-S8AKwICCqKnDII-Mr+Tg+wEII5CarYNDLww0DsIgvDEMI4jWFI8iVWo9VaO1Spe05A1mmagVB2FUVxXgRgpRlOUrBEx0xJdSSQGk714jk-Sg2IZSwzUwRo08TTyxTXSMyzQzMnzLqixLKQLIraya2qOy8gbWkm2c1s3I7GavLZPUuUNZbhiFEUkQ2yUIGlWU9ssGKDCMBdzAoFc8bXS8Ny3HdM3StrMqHU0cokPK6rAwbSqy94Kv-AjasEO9CrZkqms51qj24YbOtQpnBD6wWBuF-CkKI77xrsH8GFdahFHwJTQ32hhTloQt8DMRUgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Debug the resolution chain with:

```bash
prs resolve github.com/acme/shared-standards/@fragments/security
```

---

## Lockfile Workflow

### Initial Setup

```bash
# 1. Add remote imports to your .prs files, then lock:
prs lock

# 2. Commit the lockfile
git add promptscript.lock
git commit -m "chore: add PromptScript lockfile"
```

### Checking for Updates

```bash
# See what would change without updating
prs update --dry-run

# Update a specific package
prs update github.com/acme/promptscript-base

# Update all packages and commit
prs update
git add promptscript.lock
git commit -m "chore(deps): update PromptScript dependencies"
```

### Verifying in CI

```bash
# Fail if lockfile is not up to date
prs lock --dry-run
```

---

## CI Pipeline Example with Vendor

This example uses vendor mode so CI never needs network access to the registry.

### Local Setup (run once or on updates)

```bash
# Sync vendor from the lockfile
prs vendor sync

# Commit vendor directory and lockfile
git add .promptscript/vendor promptscript.lock
git commit -m "chore: vendor PromptScript dependencies"
```

### GitHub Actions Pipeline

```yaml
# .github/workflows/promptscript.yml
name: PromptScript CI

on:
  push:
    paths:
      - '.promptscript/**'
      - 'promptscript.yaml'
      - 'promptscript.lock'

jobs:
  compile:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '24'

      - name: Install PromptScript
        run: npm install -g @promptscript/cli@2

      - name: Check vendor is in sync
        run: prs vendor check

      - name: Validate
        run: prs validate --strict

      - name: Compile
        run: prs compile

      - name: Check for uncommitted changes
        run: |
          git diff --exit-code || {
            echo "::error::Compiled files are out of date. Run 'prs compile' locally."
            exit 1
          }
```

### GitLab CI Pipeline

```yaml
# .gitlab-ci.yml
promptscript:
  image: node:22
  script:
    - npm install -g @promptscript/cli@2
    - prs vendor check
    - prs validate --strict
    - prs compile
    - git diff --exit-code
  only:
    changes:
      - .promptscript/**/*
      - promptscript.yaml
      - promptscript.lock
```

---

## Troubleshooting

### Authentication Failed

```
Error: Git authentication failed
```

**Solutions:**

1. Check your token environment variable is set: `echo $GITLAB_TOKEN` (or your configured `tokenEnvVar`)
2. Verify token has the required scope:
   - GitHub: `repo` scope
   - GitLab: `read_repository` scope
   - Gitea: `read:repository` scope
3. For SSH, ensure key is added: `ssh-add -l`
4. For self-hosted servers, verify the URL is correct and accessible from your network

### Registry URL Redirects

```
The registry URL https://gitlab.example.com/org/registry answers with a redirect (HTTP 301).
```

With token authentication, redirects are not followed, because Git would send the token to the new
address. A URL without `.git` is first tried again with the suffix on the same host, which covers
GitLab. If it still redirects, set `git.url` to the repository address the
server redirects to, without `/info/refs` and what follows it.

### Ref Not Found

```
Error: Git ref not found: v2.0.0
```

**Solutions:**

1. List available tags: `git ls-remote --tags <url>`
2. Use existing branch/tag
3. Check for typos in version

### Cache Issues

```bash
# Force refresh to bypass cache
prs pull --refresh
```

## Best Practices

1. **Version your registry** - Use semantic versioning with Git tags
2. **Pin production versions** - Don't use `main` in production
3. **Document changes** - Maintain a CHANGELOG.md
4. **Test before releasing** - Validate all .prs files before tagging
5. **Use short TTL in dev** - Faster iteration with `ttl: 60000`
