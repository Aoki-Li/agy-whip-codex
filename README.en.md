<div align="center">

<img src="./assets/mascot.png" alt="agy-whip-codex mascot" width="148" />

# agy-whip-codex (Agent Overseer · Codex & DeepSeek Harness Edition)

**Let divergent Gemini brief rigorous Codex & DeepSeek Harness workers — and whip them through review loops.**  
A lightweight native **Google Antigravity** dual-engine plugin for **Antigravity + OpenAI Codex + DeepSeek Harness (DSH)**.

[简体中文](./README.md) · **English**

[![Upstream: kingrichsound/agy-whip-codex](https://img.shields.io/badge/Upstream-kingrichsound%2Fagy--whip--codex%20v1.5.7-1d4ed8?style=flat-square)](https://github.com/kingrichsound/agy-whip-codex)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2020-339933?style=flat-square)](https://nodejs.org/)
[![Protocol](https://img.shields.io/badge/Runtime-Codex%20%2B%20DSH%20Headless-047857?style=flat-square)](https://openai.com/codex/)
[![License: MIT](https://img.shields.io/badge/License-MIT-047857?style=flat-square)](./LICENSE)

</div>

> [!IMPORTANT]
> **Open-Source Attribution & Upstream Credits**:
> - This repository is a downstream fork of **[kingrichsound/agy-whip-codex](https://github.com/kingrichsound/agy-whip-codex)** created by **[@kingrichsound](https://github.com/kingrichsound)** under the [MIT License](./LICENSE) (`Copyright (c) 2026 kingrichsound`). Full credit goes to the original author for the core architecture, as well as upstream contributors **[@loosqk](https://github.com/loosqk)** (PR #3 speed tiers, PR #4 orphaned worktree recovery & sidebar cleanup), **[@cangercat](https://github.com/cangercat)** (PR #5 `standard` tier alias), and **[@HamsterKun](https://github.com/HamsterKun)** (PR #2 Windows AppX Codex detection).
> - Maintained by **[@Aoki-Li](https://github.com/Aoki-Li)** with Antigravity (Gemini) for dual-engine Codex + DeepSeek Harness workflows.

- **Official Local Runtimes Only**: Talks directly to your local official `codex app-server --stdio` and local `DeepSeek Harness` headless CLI (`dsh --profile headless`) — **zero third-party proxies**; all job state and blackboard data stay locally under `${PLUGIN_DATA}`.
- **Zero Everyday Overhead**: No always-on `AGENTS.md` or `hooks.json`. Optional 6h-cached GitHub Releases check can be disabled via `CODEX_OVERSEER_DISABLE_UPDATE_CHECK=1`.

---

## What's New in This Fork (Authored by Antigravity / Gemini)

- **Dual-Engine Codex + DeepSeek Harness (DSH) Orchestration**:
  - Switch default execution backend (`Codex` / `DSH`) directly in the sidebar, with automatic DSH routing for `deepseek-*` / `glm-*` models.
  - Adds [`src/dsh-runtime.mjs`](./src/dsh-runtime.mjs) and [`scripts/dsh-clean-exit.mjs`](./scripts/dsh-clean-exit.mjs) sharing the same session-scoped blackboard and detached Git worktree workflow for mixed Codex + DSH parallel runs.
- **Engine-Aware Top Quota / Balance Strip**:
  - On **Codex**: displays native 5h / weekly subscription remaining quota bars; click to refresh Codex quota.
  - On **DSH**: switches instantly to **DeepSeek Balance & Today's Usage** ([`src/dsh-usage.mjs`](./src/dsh-usage.mjs)), syncing with local `~/.dsh/.dshw-usage.json` and refreshing live from `https://api.deepseek.com/user/balance` via `DEEPSEEK_API_KEY` in `~/.dsh/.credentials.yaml`.
- **Per-Engine Independent Reasoning Efforts & Clear UI Labels**:
  - Separate persisted defaults for Codex (`reasoningEffort`) and DSH (`dshReasoningEffort`) so switching engines never overwrites the other's preference.
  - DeepSeek models in DSH expose their true 4 levels (`Off / Low / High / Max`), while third-party DSH models dynamically read `reasoningEfforts` from `cordis.patch.yml`.
  - Codex effort buttons and speed tiers match Codex Desktop's localized labels and icons (`低 / 中 / 高 / 极高 / Max / Ultra / 🔄 持续` + `⚡ 快速`) with live inline descriptions.
- **Silent Codex Thread Hiding**:
  - Starts Codex threads with `threadSource: "ambient_suggestions"` and archives completed threads via `thread/archive` so overseer runs do not clutter the Codex Desktop sidebar.
- **Windows Heartbeat Sidecars, Lock Hardening & History Compaction**:
  - Syncs upstream `v1.5.7` lightweight `*.hb.json` heartbeat sidecars and NTFS transient `EBUSY/EPERM/EACCES` retries, eliminating `jobs.json` write storms during multi-worker runs, plus automatic archival compaction.
- **Context-Lean Token-Saving Workflow**:
  - Opt-in blackboard for single jobs, incremental `board_read` pin deduplication, selective `board_clear` pruning, 60m uninterrupted `fs.watch` waiting (avoiding mid-run 10m cold-cache wakeups), 3-tier verification, and 2-whip stop-loss Handoff Relay.
- **Orphaned Worktree Recovery & Sidebar Cleanup (from upstream PR #4 by [@loosqk](https://github.com/loosqk))**:
  - Adds a "Clean up Worktree" action with inline two-step confirmation in job details, safely recovering orphaned worktrees even if the original repository was moved or deleted.
- **Rebranded to "Agent 监工" (Agent Overseer)**:
  - Unified dual-engine branding across sidebar titles and manifests while keeping internal directory (`agy-whip-codex`) and MCP tool names (`open_codex_monitor`, `codex_*`) 100% backwards-compatible.

---

## Preview (Upstream Reference)

<table>
  <tr>
    <th width="50%">Light Mode · Job Monitor & Colored Git Diff</th>
    <th width="50%">Dark Mode · Multi-Turn Markdown Replies</th>
  </tr>
  <tr>
    <td align="center" valign="top">
      <img src="./assets/sidebar-preview-en.png" alt="Light Mode: remaining quota strip, parallel worktree jobs, workspace badges, and colored Git Diff" width="100%" />
    </td>
    <td align="center" valign="top">
      <img src="./assets/preview-dark-markdown-en.png" alt="Dark Mode: multi-turn Markdown replies and GPT-Speak dock" width="100%" />
    </td>
  </tr>
</table>

<div align="center">
  <p><strong>Conversation-Scoped Collaboration Board · Pinned Contracts & Multi-Agent Feed</strong></p>
  <img src="./assets/preview-board-en.png" alt="Collaboration Board: pinned Markdown contracts and async agent messages" width="480" />
</div>

---

## Highlights

- **Reload-Proof Detached Runner**: Each turn runs in a double-forked worker (`scripts/job-runner.mjs`) that survives MCP reloads, with zero idle background daemons.
- **Remaining Quota & Silent Updates**: Subtle top strip reads native Codex 5h / weekly remaining quota or live DeepSeek balance & daily spend, and checks GitHub Releases via strict SemVer 2.0.0.
- **Per-Model Speed Tiers (`Fast` / `Ultrafast`)**: Discovers each model's supported `service_tier` dynamically (follow `~/.codex/config.toml`, Standard, `Fast`, or `Ultrafast`), with sidebar defaults and one-off overrides on `codex_dispatch` / `codex_whip`.
- **Workspace Indicator & Colored Diff**: Shows sandbox + directory/worktree state side by side, click-to-copy full path, and clickable file pills that open directly in Antigravity.
- **Multi-Turn Markdown & One-Click Whip**: Shared `Raw / MD` toggle (`marked` + `DOMPurify`), last 20 turns of replies and prompts, plus same-thread rework feedback.
- **Parallel Worktrees & Blackboard**: Run multiple Codex and DSH roles concurrently in isolated detached Git worktrees with a `session_id`-scoped blackboard and `fs.watch` wakeup. Clean up a worktree directly from the sidebar's job details, with an extra confirmation for dirty or orphaned worktrees.
- **Optional GPT-Speak Toggle (L0–L3)**: Off (`L0`) by default; styles Overseer → Worker prompts only, keeping user chat and code untouched.

---

## Quick Install

**Prerequisites**: Google Antigravity · Node.js ≥ 20 · Git · Signed-in official Codex CLI / Desktop (`CODEX_BINARY_PATH`) and/or DeepSeek Harness (`DSH_BINARY_PATH`)

### Option 1: Ask Gemini (Antigravity) to Install It (Recommended)

> "Install this Antigravity plugin for me: https://github.com/Aoki-Li/agy-whip-codex (git clone to `~/.gemini/config/plugins/agy-whip-codex`, then run `npm ci && npm run build:ui`)."

### Option 2: Build from Source

```powershell
# Windows (PowerShell)
$p = Join-Path $HOME '.gemini\config\plugins\agy-whip-codex'
git clone https://github.com/Aoki-Li/agy-whip-codex.git "$p"; Set-Location "$p"; npm.cmd ci --no-audit --no-fund; npm.cmd run build:ui
```

```bash
# macOS / Linux
p="$HOME/.gemini/config/plugins/agy-whip-codex"
git clone https://github.com/Aoki-Li/agy-whip-codex.git "$p" && cd "$p" && npm ci --no-audit --no-fund && npm run build:ui
```

Enable **Agent 监工** in **Customizations** or open it via **`+` → Agent 监工** in the right sidebar.

---

<details>
<summary>Project Structure</summary>

```text
./
├── plugin.json / mcp_config.json / package.json / THIRD_PARTY_NOTICES.md
├── assets/                   # Icon, mascot & sidebar previews
├── src/
│   ├── server.mjs            # Reload-safe MCP proxy, dual-engine routing & sidebar API
│   ├── job-store.mjs         # Atomic locks, dual-engine settings, auto-compaction & persistence
│   ├── codex-runtime.mjs     # Official codex app-server client, speed tiers, silent archiving & worktrees
│   ├── dsh-runtime.mjs       # [Fork] DeepSeek Harness headless client & model/effort discovery
│   ├── dsh-usage.mjs         # [Fork] DeepSeek balance & daily usage tracker (local ledger + API)
│   ├── rate-limits.mjs       # Codex remaining quota normalizer & PII allowlist
│   ├── workspace.mjs         # Cross-platform workspace lifecycle formatter
│   ├── worktree-cleanup.mjs  # Detached & orphaned worktree verification and cleanup engine
│   ├── update-check.mjs      # Strict SemVer 2.0.0 & GitHub Releases checker
│   ├── board-store.mjs       # Session-scoped blackboard store
│   ├── dragon-speak.mjs      # Optional one-way GPT-Speak (L0–L3) prompt styling
│   └── ui/                   # index.html / app.ts / diff.ts / markdown.ts / html.ts
├── scripts/                  # job-runner.mjs / build-ui.mjs / board-mcp.mjs / wait-job.mjs / dsh-clean-exit.mjs / sync-plugin.mjs
└── skills/codex-overseer/    # On-demand SKILL.md & GPT-Speak corpus
```

</details>

## Credits & License

- **Original Author & Upstream Repository**: [@kingrichsound](https://github.com/kingrichsound) · [kingrichsound/agy-whip-codex](https://github.com/kingrichsound/agy-whip-codex) ([MIT License](./LICENSE), `Copyright (c) 2026 kingrichsound`).
- **Upstream Contributors**: [@loosqk](https://github.com/loosqk) (PR #3 Codex speed tiers, PR #4 orphaned worktree recovery & sidebar cleanup), [@cangercat](https://github.com/cangercat) (PR #5 `standard` speed tier alias), [@HamsterKun](https://github.com/HamsterKun) (PR #2 Windows AppX Codex detection).
- **Dual-Engine Fork Maintainer**: [@Aoki-Li](https://github.com/Aoki-Li) (developed and verified with Antigravity / Gemini).
- GPT-Speak rules & corpus adapted from [gpt-dragon-speak](https://github.com/2909603024qwj-spec/gpt-dragon-speak) (MIT); UI build bundles [marked](https://github.com/markedjs/marked) and [DOMPurify](https://github.com/cure53/DOMPurify) (see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)).
- Licensed under the [MIT License](./LICENSE).
