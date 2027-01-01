# PromptScript Roadmap

> **Vision:** Make PromptScript the industry standard for AI context management—the Terraform of prompts.

## ✅ Recently Completed

### VS Code Extension

**Goal:** Help while you write `.prs` files ([guide](docs/guides/vscode.md)).

- [x] **Syntax highlighting** - TextMate grammar, brackets, comments, folding, indentation and a file icon
- [x] **Diagnostics** - errors and warnings as you type, from a bundled language server with the existing parser and validator
- [x] **Completion** - directives and blocks with snippets, fields and fixed values, the same in the playground
- [x] **Navigation** - go to definition, references in the open file, and the outline
- [x] **Hover** - help for directives, blocks and fields, and which file sets a value
- [x] **Format Document** - the same result as `prs fmt`
- [x] **Check of the project** - missing imports and `@extend` without a target, and go to definition for imports from a registry, in a workspace which you trust
- [x] **CI/CD** - automated build and publish to VS Code Marketplace

### Migration from Other Tools

**Goal:** Move a whole project, not only single instruction files.

- [x] **Ruler** - `prs migrate` takes rules, skills, subagents, MCP servers and targets ([guide](docs/guides/migrate-from-ruler.md))
- [x] **rulesync** - the same, and commands, hooks and permissions ([guide](docs/guides/migrate-from-rulesync.md))
- [x] **AI-assisted migration** - `prs migrate --llm` writes a prompt, and your AI tool converts the files ([guide](docs/guides/ai-migration-best-practices.md))

### Entries for Some Targets

**Goal:** Choose which tools get an entry.

- [x] **`onlyFor`** - a list of targets on guards, skills, agents, shortcuts, commands, MCP servers and hooks ([reference](docs/reference/language.md#entries-for-some-targets))

### Scan of Skill Files

**Goal:** Check a skill as a whole.

- [x] **All text files of a skill** - `prs validate` and `prs compile` scan reference texts, scripts and data next to `SKILL.md` ([guide](docs/guides/security.md#files-of-a-skill))

### Reverse Parser (`prs import`)

**Goal:** Convert existing AI instructions back to PromptScript.

- [x] **`prs import` command** — Converts `.md`, `.cursorrules`, `CLAUDE.md`, `AGENTS.md` etc. to `.prs` format
- [x] **Intelligent block mapping** — Detects identity, context, standards, restrictions sections
- [x] **Multi-format support** — Handles Markdown, YAML frontmatter, plain text

### Skill System Enhancements

**Goal:** Make skills more powerful and composable.

- [x] **Parameterized skills** — Template parameters in SKILL.md frontmatter with `{{variable}}` interpolation
- [x] **Skill folders with shared resources** — `.promptscript/shared/` directory for cross-skill resources with `@shared/` prefix
- [x] **Skill dependencies** — `requires` field for declaring skill dependencies, PS016 validation (circular dep detection)
- [x] **Skill contracts** — `inputs`/`outputs` typed fields (`string`, `number`, `boolean`, `enum`), PS017 validation
- [x] **Skill Overlay / Extends — Phase 1 (MVP)** — `references` property on skills; skill-aware `@extend` semantics (replace/append/shallow-merge per property); `references` in SKILL.md frontmatter; PS025 (valid-skill-references) and PS026 (safe-reference-content) validator rules; formatter support for directory mode (Claude, GitHub, Factory) and inline mode (Cursor, Antigravity)

### Policies and Videos

- [x] **Forbidden patterns** on prompts through `content-rules`
- [x] **Mandatory inheritance** from approved bases for skill extensions through `registry-allowlist`
- [x] **Video walkthroughs** - [YouTube introduction](https://youtu.be/aZBhEFVImHQ)

### Skill Overlay / Extends - Phase 2

**Goal:** Tooling for skill overlays.

- [x] **`prs inspect --layers`** - per-property merge layers of a compiled skill
- [x] **Negation syntax** - remove individual `requires` or `references` entries with a `!` prefix in `@extend`
- [x] **`sealed` modifier** - a skill property which overlays can not change
- [x] **Overlay-aware suggestions** - `prs init` finds `@extend` relations between suggested skills

### Skill Overlay / Extends - Phase 3

**Goal:** Supply-chain integrity and enterprise policy controls for skill overlays.

- [x] **Integrity hashes in lockfile** - Content hashes for `references` files are recorded in `promptscript.lock` (#225)
- [x] **Policy engine** - Org-level `layer-boundary`, `property-protection` and `registry-allowlist` policies on skill extensions, evaluated by `prs validate` and `prs check` ([guide](docs/guides/policy-engine.md))

### Web Playground

**Goal:** Try PromptScript without installing anything.

- [x] **Browser-compatible compiler** (pure JS, no WASM needed)
- [x] **Interactive browser editor**
  - Monaco editor with PRS syntax highlighting
  - Live preview of all output formats (GitHub, Claude, Cursor, Antigravity)
  - Share via URL with config settings
  - Multi-file support with tab-based editing
- [x] **Example gallery** (10 examples from beginner to advanced)
- [x] **Config panel** for target/formatting settings

### Parameterized Inheritance

**Goal:** Enable reusable, configurable rule templates through parameterized inheritance.

- [x] **Basic parameters** — `(key: value)` syntax, string interpolation `{{var}}` in `@inherit`, `@use`, and `@skills`
- [x] **Type validation** — Validate param types at compile time (PS009 for `@params`, PS015 for `@skills`)

### 50 AI Agent Targets

**Goal:** Support all major AI coding assistants — **done.**

GitHub Copilot, Claude Code, Cursor, Google Antigravity, Factory AI, OpenCode, Gemini CLI, Windsurf, Cline, Roo Code, Codex, Continue, Augment, Goose, Kilo Code, Amp, Trae, Junie, Kiro CLI, Cortex, Crush, Command Code, Kode, MCPJam, Mistral Vibe, Mux, OpenHands, Pi, Qoder, Qwen Code, Zencoder, Neovate, Pochi, AdaL, iFlow, OpenClaw, CodeBuddy, Aider, Amazon Q, Deep Agents, Devin, ForgeCode, Grok, Hermes Agent, Jules, Kimi, Mimo, Warp, Zed, GitLab Duo.

### Remote Git Registry

**Goal:** Share configs via Git repositories.

- [x] Git repository as registry (public and private)
- [x] Registry aliases with three-level merge (system > user > project)
- [x] Go-style URL imports (`@use github.com/org/repo/@path`)
- [x] Lockfile (`promptscript.lock`) for reproducible builds
- [x] Vendor mode (`prs vendor sync/check`) for offline/air-gapped CI
- [x] Auto-discovery of SKILL.md, agents, commands from repos without .prs files
- [x] Private repo auth via SSH keys and GITHUB_TOKEN

### Docker & CI/CD

- [x] **Docker container** — Pre-built image with PromptScript CLI ([Docker guide](docs/guides/docker.md))
- [x] **`prs upgrade`** — Update syntax version with automatic migrations
- [x] **`prs migrate`** — Convert existing `.md`, `.cursorrules`, `CLAUDE.md` to PromptScript

### Application Prompts

**Goal:** Write the prompts an application sends to a model in `.prs` files.

- [x] **`@prompts` block** - typed inputs, output contracts, model references and governance fields, checked by PS042-PS046
- [x] **Runtime slots** - `{{input.name}}` marks a value the application supplies, validated against the declared inputs
- [x] **`bundle` and `prompt-text` targets** - opt-in targets that write content-hashed JSON bundles and Markdown previews ([guide](docs/guides/application-prompts.md))
- [x] **Playground preview** - preview prompt bundles in the browser with the Support Refund Reply example; four runnable [examples](docs/examples/application-prompts.md) in the docs
- [x] **Prompt policies** - required metadata, risk floors, model allowlists and content rules on `@prompts` entries through PS030, owner, reviewer and data class checks through PS047 ([guide](docs/guides/policy-engine.md#prompt-policies))
- [x] **CODEOWNERS from governance** - `prs governance codeowners` gives prompt files to their owners, approval roles to their teams and config and release files to the admins ([guide](docs/guides/codeowners.md))
- [x] **Releases** - `prs release build`, `promote`, `split`, `rollback` and `status` store bundles under their content hash and record which hash each environment serves, `status --base` checks labels against a base ref, and `status --check-models` flags labels on retired or retiring models ([guide](docs/guides/releases.md))
- [x] **Approvals and promotion gates** - `prs approve` writes approval records bound to the content hash, and `prs release promote` refuses a prompt version when a `required-approvals` policy at severity `error` finds no record for it (a `warning` is reported, not blocking)

### Evals, Audit Log and Models

**Goal:** Test prompts, follow their changes and keep their models current.

- [x] **Prompt testing framework** ([guide](docs/guides/evals.md))
  - [x] Define test cases for prompts - eval suites with JSONL, CSV or YAML datasets and assertions
  - [x] Run against multiple models - `prs eval run` with a replay cache and a cost budget, `prs eval compare` for reports
  - [x] Run suites against what an environment serves - `prs eval run --label <env>`
  - [x] Scheduled live check of what an environment serves - drift workflow recipe ([guide](docs/guides/ci.md#scheduled-drift-check))
  - [x] Score effectiveness with an LLM judge - llm-judge assertions with rubric prompts, majority runs and agreement with human labels
- [x] **Audit logging** - `prs audit log` reads prompt changes, approvals, promotions, rollbacks and config changes from Git history, with merge-aware events and a check against `HEAD` ([guide](docs/guides/releases.md#audit-log))
  - [x] Track who changed what and when
  - [x] Git-native audit trail
  - [x] Export to SIEM systems (JSON and CEF)
  - [x] Experiment arms and weights as audit log events (`experiment-started`, `experiment-changed`, `experiment-ended`)
- [x] **Model catalog** with lifecycle status, successors, and per-target model names (`models` in `promptscript.yaml`)
- [x] **Supported model set**, with PS041 warnings for deprecated, retired, and out-of-set models

### Formatting and Configuration Layers

**Goal:** Keep `.prs` files consistent and share configuration across teams.

- [x] **`prs fmt`** - Formats `.prs` files with a canonical printer that keeps blank lines and round-trips the source
- [x] **Config `extends`** - `promptscript.yaml` can extend a base configuration file, with base policies kept ([reference](docs/reference/config.md))
- [x] **Monorepo support** - `builds` in `promptscript.yaml` compiles each package, with a shared base through `extends` ([reference](docs/reference/config.md#builds))
- [x] **Rule settings** - `validation.rules` sets the severity of each rule ([reference](docs/reference/config.md#validation))
- [x] **System config** - `/etc/promptscript/config.yaml` is read under the user config ([guide](docs/guides/user-config.md))

---

## 🎯 Current Focus

### Parameterized Inheritance — Advanced Features

**Goal:** Let a parameter choose which files are imported.

- [ ] **`@use by`** - map the value of an enum parameter to a file, so validate, policies and the lockfile still know all the files

---

## 🔜 Next Up — Foundation & Ecosystem

### 1. Skill Overlay / Extends — Phase 2

**Goal:** Tooling and advanced authoring support for skill overlays.

- [ ] **Semantic base/overlay validation** — Warn when an overlay redefines a property that is semantically incompatible with its base

### 2. CI/CD Integration

**Goal:** Make it effortless to integrate PromptScript into existing workflows.

- [ ] **GitHub Action (`promptscript/action`)**
  - Reusable action for `prs validate` and `prs check`
  - Support version selection via inputs
  - Auto-comment on PRs with drift detection results
  - **Usage:** `uses: promptscript/action@v1`

- [ ] **Pre-commit hook**
  - Auto-format and validate `.prs` files on commit
  - Regenerate outputs if source changed

- [ ] **GitLab CI template**
- [ ] **Azure DevOps task**

### 3. Developer Experience

**Goal:** Improve internal development velocity and quality safeguards.

- [ ] **Watch mode improvements**
  - Incremental compilation (only changed files)
  - Live reload in editors

- [ ] **Better error messages**
  - Actionable suggestions for common errors
  - Links to documentation

- [ ] **CLI enhancements**
  - `prs doctor` — Diagnose common configuration issues

---

## 🔮 Future — IDE Integration & Registry

### 4. Language Server Protocol (LSP)

**Goal:** World-class editing experience in any editor.

- [ ] **More in `@promptscript/language-server`** (private, bundled in the VS Code extension)
  - Completion of inherited values and of names from other files
  - Completion of paths behind `@use` and `@inherit`
  - Jump-to-definition for names from other files
  - Code actions (quick fixes)
  - Rename refactoring

### 5. VS Code Extension - Commands and Preview

**Goal:** Run PromptScript from the editor.

- [ ] **Command palette** - compile, validate, migrate from VS Code
- [ ] **Preview pane** - compiled output side-by-side

### 6. Public Registry

**Goal:** Enable sharing and reusing rule sets across organizations.

- [ ] **Registry service** (`registry.getpromptscript.dev`)
  - Publish packages: `prs publish @myorg/typescript-standards`
  - Scoped packages: `@company/*`
  - Versioning with semver
  - README display and documentation

- [ ] **CLI integration**
  - `prs login` / `prs logout`
  - `prs publish` / `prs unpublish`
  - `prs search <query>`
  - `prs info @scope/package`

- [ ] **Curated starter packs**
  - `@promptscript/typescript-strict`
  - `@promptscript/security-basics`
  - `@promptscript/python-best-practices`
  - `@promptscript/react-patterns`

---

## 🏢 Future — Enterprise & Security

### 7. Enterprise Features

**Goal:** Make PromptScript production-ready for large organizations.

- [ ] **Self-hosted HTTP registry** (Docker image, OIDC/SAML auth)

- [ ] **Policy enforcement**
  - Required sections in all projects
  - Compliance templates (SOC2, HIPAA, PCI-DSS)

### 8. Security & Compliance

**Goal:** Ensure prompts don't introduce security risks.

- [ ] **`prs audit` command**
  - Scan for secrets in prompts
  - Validate against security policies

- [ ] **Signed packages**
  - GPG signing for published packages
  - Verification on install
  - Trust chain for enterprise registries

- [ ] **SBOM generation**
  - Track dependencies in prompt inheritance
  - Export as CycloneDX/SPDX

### 9. Analytics & Insights

**Goal:** Understand how prompts are being used.

- [ ] **Usage metrics**
  - Compilation frequency
  - Most used inherited packages
  - Error patterns

- [ ] **Drift detection dashboard**
  - Track when compiled outputs get stale
  - Alert on configuration changes

- [ ] **Developer satisfaction metrics** next to `prs eval compare`

---

## 🌐 Future — Ecosystem & Community

### 10. Plugin System

**Goal:** Make PromptScript extensible.

- [ ] **Plugin API**
  - Custom formatters
  - Custom validators
  - Custom resolvers

- [ ] **Plugin registry**
  - `prs plugin install @community/windsurf-formatter`

- [ ] **Hooks system**
  - Pre-compile, post-compile, pre-validate

### 11. AI-Specific Features

**Goal:** Optimize prompts for different models.

- [ ] **Model-specific optimizations**
  - Auto-adjust for GPT-4 vs Claude vs Gemini
  - Token budget warnings
  - Context window management

- [ ] **Model version targeting**
  - [ ] `prs models` commands - list and show catalog models, upgrade model references in `.prs` files
  - [ ] Model-specific guidance rules - emphasis, redundant reasoning prompts, instruction budget
  - [ ] Different outputs per model version (conditional content variants)

### 12. Documentation & Community

**Goal:** Build a thriving community.

- [ ] **Interactive tutorials**
- [ ] **Migration guides** for more tools
- [ ] **Enterprise case studies**
- [ ] **Discord community**
- [ ] **Contribution bounty program**

---

## 🤔 Under Consideration

_These features are being evaluated based on community interest. Vote with 👍 on GitHub issues!_

- [ ] **Multi-language support** — Prompts in different human languages
- [ ] **Real-time collaboration** — Google Docs-style editing
- [ ] **GitHub App** — Auto-create PRs when standards change
- [ ] **Slack/Teams integration** — Notifications and approvals
- [ ] **JetBrains plugin** — Full IDE integration
- [ ] **Neovim plugin** — LSP + Treesitter support
- [ ] **GitHub Linguist registration** — `.prs` syntax highlighting on GitHub (requires TextMate grammar + adoption)

---

## 📣 How to Contribute

We're actively looking for contributors and sponsors! Here's how you can help:

1. **Build integrations** — GitHub Action, pre-commit hooks, CI templates
2. **Write documentation** — Tutorials, guides, examples
3. **Test and report** — Try PromptScript and file issues
4. **Spread the word** — Blog posts, talks, social media
5. **Sponsor development** — [GitHub Sponsors](https://github.com/sponsors/mrwogu)

See [CONTRIBUTING.md](CONTRIBUTING.md) for detailed guidelines.
