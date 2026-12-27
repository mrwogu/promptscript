# AGENTS.md Confirmed in the Source

The file which these open source tools read as project instructions, taken from the code of each
tool. The tools were read, not run. Up to 1.29 PromptScript wrote another file for them.

## Family index

| Target       | Source URL                                      | Commit  | File in the repository                               | Retrieved  | Expected path | Scope           |
| ------------ | ----------------------------------------------- | ------- | ---------------------------------------------------- | ---------- | ------------- | --------------- |
| opencode     | https://github.com/anomalyco/opencode           | 87cd485 | `packages/core/src/instruction-discovery.ts`         | 2026-12-27 | `AGENTS.md`   | formatter-scope |
| openclaw     | https://github.com/openclaw/openclaw            | 22fb56c | `src/agents/workspace-bootstrap-policy.ts`           | 2026-12-27 | `AGENTS.md`   | formatter-scope |
| pi           | https://github.com/earendil-works/pi            | 295ba95 | `packages/coding-agent/src/core/resource-loader.ts`  | 2026-12-27 | `AGENTS.md`   | formatter-scope |
| mistral-vibe | https://github.com/mistralai/mistral-vibe       | 41cad90 | `vibe/core/config/harness_files/_harness_manager.py` | 2026-12-27 | `AGENTS.md`   | formatter-scope |
| openhands    | https://github.com/OpenHands/software-agent-sdk | 4e59909 | `openhands-sdk/openhands/sdk/skills/skill.py`        | 2026-12-27 | `AGENTS.md`   | formatter-scope |
| mux          | https://github.com/coder/xum                    | 6594a87 | `src/node/utils/main/instructionFiles.ts`            | 2026-12-27 | `AGENTS.md`   | formatter-scope |
| neovate      | https://github.com/neovateai/neovate-code       | 0a24b36 | `src/rules.ts`                                       | 2026-12-27 | `AGENTS.md`   | formatter-scope |
| pochi        | https://github.com/TabbyML/pochi                | 949a2b8 | `packages/common/src/tool-utils/custom-rules.ts`     | 2026-12-27 | `AGENTS.md`   | formatter-scope |
| kode         | https://github.com/shareAI-lab/Kode-CLI         | 2b8a532 | `packages/core/src/utils/projectInstructions.ts`     | 2026-12-27 | `AGENTS.md`   | formatter-scope |

## Per-target notes

- **OpenCode** reads `CLAUDE.md` only when there is no `AGENTS.md`. Skills in `.opencode/skills/`
  are read (`packages/core/src/config/discovery.ts`, `packages/core/src/config/plugin/skill.ts`).
- **OpenClaw** reads `AGENTS.md` of the agent workspace, by default `~/.openclaw/workspace`
  (`src/agents/workspace-default-path.ts`). Skills are read from `skills/` and `.agents/skills/`
  of the workspace (`src/skills/loading/workspace-skill-roots.ts`), not from `.openclaw/skills/`.
- **Pi** takes the first of `AGENTS.override.md`, `AGENTS.md` and `CLAUDE.md`.
- **Mistral Vibe** reads only `AGENTS.md`.
- **OpenHands** also reads `.cursorrules`, `agent.md`, `claude.md` and `gemini.md`, in any case.
- **Mux** takes the first of `AGENTS.md`, `AGENT.md` and `CLAUDE.md`.
- **Neovate** reads `AGENTS.md`, `CLAUDE.md` and `NEOVATE.md` together.
- **Pochi** also reads `README.pochi.md`. Skills in `.pochi/skills/` are read
  (`packages/vscode/src/lib/skill-manager.ts`).
- **Kode** reads `AGENTS.override.md` or `AGENTS.md`, and `CLAUDE.md` as a legacy file.
