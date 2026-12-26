---
title: Add a Skill, an Agent and an MCP Server
description: Add a skill, an agent and an MCP server to a PromptScript project, compile them for Claude Code, GitHub Copilot and Cursor, and read the target warnings.
---

# Add a Skill, an Agent and an MCP Server

This page goes on with the project from [Getting Started](../getting-started.md#quick-start-new-projects).
It compiles for Claude Code, GitHub Copilot and Cursor.

- A **skill** is a task with instructions. The AI tool loads it when the task comes up.
- An **agent** is a helper with its own instructions, tools and skills.
- An **MCP server** gives the AI tool access to something outside, for example files or an issue tracker.

## 1. Add Them to the Source

Put this at the end of `.promptscript/project.prs`:

```promptscript
@skills {
  code-review: {
    description: "Review code changes before merge"
    allowedTools: ["Read", "Grep", "Bash"]
    content: """
      Read the diff. Check that it is correct, that request bodies are validated,
      and that each bug fix has a test. List the problems with file and line.
    """
  }
}

@mcpServers {
  files: {
    transport: "stdio"
    command: ["npx", "-y", "@modelcontextprotocol/server-filesystem", "."]
  }
}

@agents {
  reviewer: {
    description: "Review pull requests"
    skills: ["code-review"]
    mcpServers: ["files"]
    content: "Review the current diff with the code-review skill. Do not change files."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1mKQBaahgANwgYczDq4OCpOEZqCDQsCDYUkAAlFrbzWqkdHAxWdQMAIxgwZibeIWplvO6xKCgLaQAVZmZKsOQIyYkIunCQAHEmtAengCEMOBwIgF04sEWOxOFgxrEQEDuncZLZeOIIGAwBReABhHAwRilBQLLDGfFKWrUJqMLCPXDYXhNACObng+JWdTaygwW2aGCgEHE2GkdGhwUWcLxvBgGEYOF4Kzc6hUEEIvAWrIUDNRABklPj4TRmCtYCRlOYTJLILAxJ5eFzWDAKNDIfteIUCkVfCRGGgAMowajNb1VOKm+CdaFYNSsOBoTbgp5wLCI5gO4HMEgkIXXCKsNCED4ReqOHMgQR1GBQEEcQhYHVYZgsKAAejg3t91HqgbgjljMBIBdtIEBNSdTuKGjB-pqTVa7W9wZqPXg-UGw1GT0mk5maDcR2pMDpDLgidk5SOcHTTGLjSm7QB0LdnqbftPbevs9qoPYY1X01xdkYbhJYIRJEwF4I1cG-WYYAvNdDwqVEABF5FYZh8QlRZljlWA4F7OJBxAfJ-gYMFqEcfAiFIcgbRoegQGbOARlYfBUjwoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The agent names the skill and the server, so the names must match. The server is the public
filesystem server. PromptScript only writes its configuration. The AI tool starts it.

## 2. Compile

```bash
prs validate --strict
prs compile
```

These files are new:

```text
  ✓ /path/to/my-app/.claude/agents/reviewer.md
  ✓ /path/to/my-app/.claude/skills/code-review/SKILL.md
  ✓ /path/to/my-app/.github/agents/reviewer.md
  ✓ /path/to/my-app/.github/skills/code-review/SKILL.md
  ✓ /path/to/my-app/.mcp.json
  ✓ /path/to/my-app/.vscode/mcp.json
```

This is the agent for Claude Code:

```text
---
# promptscript-generated: 2026-12-26T03:59:36.538Z | source: .promptscript/project.prs | target: claude
name: reviewer
description: Review pull requests
skills:
  - code-review
mcpServers: ["files"]
---

Review the current diff with the code-review skill. Do not change files.
```

## 3. Read the Warnings

There is nothing for Cursor in the list. The compiler says why:

```text
Warnings (4):
  ⚠ PS4003: Agent "reviewer": field "skills" is not supported by target "github" and will be omitted.
    suggestion: Field support: emitted by claude, grok; transformed by codex.
  ⚠ PS4003: Target "cursor" version "modern" cannot emit @agents and will omit it.
    suggestion: Use a version that emits agents: full.
  ⚠ PS4002: Target "cursor" version "modern" cannot emit @skills and will omit it.
    suggestion: Use a version that emits skill output: full.
  ⚠ PS4002: Target "cursor" version "modern" cannot emit @mcpServers and will omit it.
    suggestion: Use a version that emits MCP output: full.
```

A target has output versions. The default version of Cursor writes no skills, agents or MCP servers. Set `full` in
`promptscript.yaml`:

```yaml
targets:
  - claude
  - github
  - cursor:
      version: full
```

Compile again. Now Cursor has its files too:

```text
  ✓ /path/to/my-app/.agents/skills/code-review/SKILL.md
  ✓ /path/to/my-app/.cursor/agents/reviewer.md
  ✓ /path/to/my-app/.cursor/mcp.json
```

Two warnings stay. The `skills` field of an agent is not written for Copilot and Cursor. The agent
still has the name of the skill in its text, so you do not need to fix this.

## Next Steps

- [Skills and Resources](../features/skills.md): skills with scripts and reference files
- [Agents](../features/agents.md): models, tools and limits of an agent
- [MCP Servers and Plugins](../features/integrations.md): remote servers and headers
- [Hooks and Workflows](../features/automation.md): run a command when an AI tool edits a file
- [Target versions](../reference/config.md#targets): all targets and their versions
