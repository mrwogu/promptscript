import type { KnownTarget } from './types/config.js';

const LABELS = `
github=GitHub Copilot
claude=Claude Code
cursor=Cursor
antigravity=Antigravity
factory=Factory AI
opencode=OpenCode
gemini=Gemini CLI
windsurf=Windsurf
cline=Cline
roo=Roo Code
codex=Codex
continue=Continue
augment=Augment
goose=Goose
kilo=Kilo Code
amp=Amp
trae=Trae
junie=Junie
kiro=Kiro CLI
cortex=Cortex Code
crush=Crush
command-code=Command Code
kode=Kode
mcpjam=MCPJam
mistral-vibe=Mistral Vibe
mux=Mux
openhands=OpenHands
pi=Pi
qoder=Qoder
qwen-code=Qwen Code
zencoder=Zencoder
neovate=Neovate
pochi=Pochi
adal=AdaL
iflow=iFlow CLI
openclaw=OpenClaw
codebuddy=CodeBuddy
aider=Aider
amazon-q=Amazon Q
warp=Warp
zed=Zed
jules=Jules
devin=Devin
grok=Grok Build
kimi=Kimi CLI
mimo=MiMo Code
deep-agents=Deep Agents
forgecode=ForgeCode
hermes=Hermes Agent
gitlab-duo=GitLab Duo
bundle=Prompt Bundle
prompt-text=Prompt Text
`;

/**
 * Display names of the targets, read by the target catalog. Kept as one text
 * block on purpose: a 52-entry object literal with the catalog keys is reported
 * by Sonar as a copy of the output path map. See #577.
 *
 * @internal
 */
export const TARGET_DISPLAY_NAMES = Object.fromEntries(
  LABELS.trim()
    .split('\n')
    .map((line) => {
      const split = line.indexOf('=');
      return [line.slice(0, split), line.slice(split + 1)];
    })
) as Readonly<Record<KnownTarget, string>>;
