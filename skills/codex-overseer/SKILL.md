---
name: codex-overseer
description: >-
  On-demand overseer workflow for delegating coding, refactoring, debugging,
  testing, or read-only code review tasks to OpenAI Codex CLI (`codex app-server`)
  or DeepSeek Harness (`dsh headless`) via this plugin's MCP proxy and sidebar
  monitor. Trigger ONLY when the user explicitly asks to use Codex, DSH / DeepSeek
  Harness, delegate/assign work to Codex or DSH, run mixed Codex+DSH parallel
  collaboration, whip/follow up on a job, open the monitor panel, or change
  Overseer Dragon-Speak.
---

# Agent Overseer (Codex / DSH) Workflow

Use this skill only when the user explicitly asks to delegate work to Codex or
DeepSeek Harness (`dsh`), run Codex + DSH together, follow up on an existing
job, run a review, open the monitor panel, or change Overseer Dragon-Speak.

Use this plugin's mounted MCP tools by the tool names below. Antigravity
automatically namespaces the server using the plugin's install directory name,
so locate the tools in the current tool list whether the directory is named
`agy-whip-codex`, `codex-whip`, or something else. The plugin proxies both the
official native `codex app-server --stdio` runtime (`backend: "codex"`) and
DeepSeek Harness (`dsh --profile headless`, `backend: "dsh"`), applies the
user's saved settings, enforces the sidebar sandbox ceiling on every turn, and
streams live progress into the side pane.

## Mounted MCP Tools

- Pass `session_id` from the current Antigravity `Conversation ID` in `<user_information>` when opening the monitor, dispatching, listing jobs, or looking up an individual job. This scopes the monitor and job lookups to the current conversation.
- `open_codex_monitor` opens or refreshes the sidebar monitor (`Agent 监工`) bound to `session_id` and accepts optional `dragon_speak_level: "L0" | "L1" | "L2" | "L3"`.
  - Call `open_codex_monitor(session_id=<Conversation ID>)` before composing the first `codex_dispatch` prompt in a conversation. This binds the side pane and reads the current `dragon_speak` level. If the user requests live monitoring for a running job, call it with the same Conversation ID.
- `codex_dispatch`: Starts a new Codex or DSH thread and turn. Along with `prompt` and `session_id`, accepts `backend` (`"codex"` | `"dsh"`), `provider` (for DSH, e.g. `deepseek-account`, `openai-codex`, `zai`), `title`, `cwd`, `sandbox`, `model`, `reasoning_effort`, `service_tier`, `developer_instructions`, `wait_seconds`, `agent_name`, `worktree`, and `enable_board`.
  - Omit `backend` when using the sidebar default, or pass `backend: "dsh"` explicitly when targeting DeepSeek Harness (`model` names starting with `deepseek-` or `glm-` also auto-route to `"dsh"`).
  - Omit `model`, `reasoning_effort`, and `service_tier` on implementation/CLI tasks so workers use saved defaults (keeping DSH `deepseek-flash` at `max` avoids costly multi-step rework; for Codex `service_tier`, pass `standard`/`default`, `fast`/`priority`, `ultrafast`, or `auto`/`inherit`). On read-only scouting, spec drafting, or diff review tasks, you may pass `reasoning_effort: "high"` (or `"low"` for simple lookups).
  - Pass `sandbox: "read-only"` for research or Code Review requests.
  - `enable_board` defaults to `false`. Leave it omitted/`false` for single-worker tasks so workers avoid extra MCP schema and board chatter; pass `enable_board: true` only for multi-worker parallel coordination.
- `codex_whip`: Sends a follow-up turn on an existing thread (`job_id`, `session_id`, `prompt`, optional `model`, `reasoning_effort`, `service_tier`, `wait_seconds`), reapplies the current sandbox ceiling, and increments the whip counter.
  - Omit `model` on `codex_whip` unless intentionally overriding within the same provider. **Never switch `provider` or cross-provider `model` via `codex_whip`** (it invalidates prompt cache and re-infers provider without an explicit override); start a fresh `codex_dispatch` instead.
- `codex_status`: Reads the job status, final response (middle-truncated if long; full output remains in the sidebar), and frozen `git diff --stat`. Omit `job_id` to list jobs.
- `codex_trace(job_id, ...)` reads timestamped execution events on demand. When you need to verify what a worker executed, pass `types: ["cmd", "patch", "tool", "search", "error"]` to inspect commands, exit codes, touched file paths, tool calls, and errors. Pass the returned `next_offset` as `offset` to read the next page. The default `limit` is 30 and the maximum is 100.
- `codex_abort`: Sends a native `turn/interrupt` signal to stop a running job.
- `codex_worktree_cleanup(job_id, session_id, force?)` removes a terminal job's detached worktree. Never pass `force: true` without explicit user authorization to discard changes or remove an orphaned worktree.
- `board_pin(session_id, key, title, content)` publishes a shared contract. `board_read(session_id, since_seq?, limit?, include_pins?)` reads the board: initial reads (`since_seq` omitted or `0`) include `pins`, while incremental reads (`since_seq > 0`) omit `pins` by default unless `include_pins: true`. Whenever you update or remove a pin mid-wave, post a short `contract` notification via `board_post` so `seq` advances, and pass `include_pins: true` at wave boundaries. `board_clear(session_id, target?, pin_keys?, message_seqs?, before_seq?)` clears everything (default), clears one section (`target: "pins" | "messages"`), or selectively unpins contracts (`pin_keys`) and prunes old messages (`message_seqs` or `before_seq`) while keeping `seq` monotonic. Every board call requires the current Conversation ID.

## Overseer Dragon-Speak (Optional L0–L3)

- When the user explicitly asks in chat to enable, change, or turn off Dragon-Speak (e.g., "把龙语调到 L2" or "关回 L0"), call `open_codex_monitor(session_id=<Conversation ID>, dragon_speak_level=<level>)` to save the level and sync the sidebar pill immediately.
- Follow `[dragon_speak: L1]`, `[dragon_speak: L2]`, or `[dragon_speak: L3]` appended by the Overseer server only when writing Overseer → Worker `codex_dispatch.prompt`, `codex_whip.prompt`, or `board_post.body`.
- Apply the level to openings, intent, review judgments, and rework feedback. Keep user-facing main chat in its usual tone.
- Keep file paths, identifiers, commands, constraints, and acceptance criteria precise. Write code, comments, docs, commit messages, and `developer_instructions` in ordinary engineering language.
- A keepalive reuses that level's existing directive. On `[dragon_speak: L0]` or when the note is absent, immediately use plain, direct engineering prose.
- If `codex_dispatch`, `codex_whip`, or `board_post` returns `dragon_speak_sync_required`, nothing was dispatched or posted yet. Immediately rewrite the `prompt` or `body` using the returned directive (or plain engineering prose for `L0`) and retry once in the same turn.

## Parallel Delegation

1. Identify independent slices of work. Use `board_pin` with the current `session_id` to record shared interface contracts, file ownership, and verification checks.
2. Dispatch each slice with the same `session_id`, a distinct `agent_name`, `enable_board: true`, and `wait_seconds: 0`. You may mix backends (e.g. `backend: "codex"` for one role and `backend: "dsh"` for another). Set `worktree: true` for concurrent Git writers. Each writer starts at the repository's committed `HEAD` in a detached worktree — uncommitted files in the main working tree are **not** visible inside detached worktrees, so put required uncommitted context directly in the concise task contract or `board_pin`. Read-only jobs and non-Git directories skip worktree creation.
3. Tell each worker to read the pinned contracts and post a `handoff` when ready for review or a `question` or `blocker` if it needs a decision. Both Codex (`overseer_board` tools `board_read`/`board_post`/`board_pin`) and DSH (`mcp__overseer_board__board_read`/`board_post`/`board_pin`) write to the same locked conversation blackboard. Use raw role names such as `backend` and `overseer` as `to` values.
4. Wait on the wave in one command. **Default to `--mode all`** so the overseer wakes once when the wave finishes instead of waking per worker (`--mode any` is only for urgent streaming dependencies):

   ```text
   node <waiter-path> --data-dir <data-dir> --jobs cx_backend:0,dsh_frontend:0 --mode all
   ```

   Reuse the waiter path and data directory from the dispatch response. Only append `--board-session <conversation-id> --board-since <seq>` when workers are expected to need mid-flight decisions. On `trigger: "board_alert"`, read incremental messages (`board_read` with `since_seq`), handle the alert, advance `since_seq` past the last handled message, and **restart the waiter** for any still-pending jobs.
5. A board post is asynchronous. To wake an idle `@agent` worker, use `codex_whip` with its `job_id` and the same `session_id`. Tell it which message or pin to read (with `include_pins: true` if pins changed). Cap automated handoffs at two hops. At the cap, handle the work directly or report the blocker.
6. Integrate each worktree's changes into the original repository and verify the integrated workspace (see Tier 2 below). After merging, call `codex_worktree_cleanup` for each job, check the result, and report any remaining worktrees and why cleanup failed.

## Wait for Completion

1. If `codex_dispatch` or `codex_whip` returns `status: running`, copy the complete `node .../scripts/wait-job.mjs --data-dir ... --job ... --whip ...` command from the reply. The whip number selects the current turn's completion signal.
2. Run the command in the background with Antigravity's `run_command`, using `WaitMsBeforeAsync=500` and `NotificationTimeoutSeconds=3600` (a 60-minute window prevents mid-run 10-minute cold-cache wakeups on 30–50m Rust/Tauri builds).
3. Stop calling tools and wait for Antigravity's reactive completion notification.
4. After the waiter reports a terminal status, call `codex_status(job_id, session_id)` once to read the final result. If the waiter exits with code 2, check the job once and start a new waiter if it is still running.

## Choose the Right Track

### Track A: Read-Only Code Review / Investigation
1. Frame the review scope concisely (`cwd`, exact files/diff base to inspect, focus areas, instruction NOT to modify files, and prioritized `file:line` findings output).
2. Call `codex_dispatch` with `sandbox: "read-only"` (leave `enable_board` omitted/`false`).
3. If the job is still running, use the completion waiter above.
4. Spot-check high-severity claims against the specific `file:line` references, then present a concise prioritized summary to the user. **Stop here unless the user asks you to fix the findings.**

### Track B: Implementation / Refactoring / Bug Fixing (Context-Lean Discipline)
1. **Frame concisely without pre-reading the whole codebase**:
   - Inspect only directory layout, module headers, or interface boundaries needed to define the seam — let the worker read full implementation files itself.
   - Keep `codex_dispatch.prompt` crisp (**target <=60 lines**): Goal, Owned Files (strict boundary), Interface/Invariants, Explicit Verification Commands, and Output Budget (`<=30` lines summary: changed files, verification results, open risks; no large code or log dumps).
   - For multi-wave milestones needing a long shared technical spec, dispatch a read-only scout first to draft the spec doc in the repo rather than generating huge inline prompts every wave.
2. **Dispatch**: Call `codex_dispatch` with a clear `title` and absolute `cwd` (keep `enable_board` off for single-worker tasks). Use the completion waiter if running.
3. **3-Tier Independent Verification** (protect overseer context while maintaining rigor):
   - **Tier 1 — Routine single-slice changes** (standard features, bugfixes, tests, mechanical refactors): Check `codex_status` `git diff --stat` **plus** `git status --porcelain` (verifying file ownership and catching untracked stray files), and run quiet verification commands (e.g. `cargo test --quiet` or printing only the tail on failure). If all checks pass and touched files stay strictly in scope, **do not dump full `git diff` or read entire modified source files into overseer context**.
   - **Tier 2 — Parallel wave integration or large cross-cutting diffs**: After integrating worktrees into the target repository, dispatch **one** fresh read-only reviewer job (`sandbox: "read-only"`, `enable_board: false`) comparing the integrated workspace against the pre-wave base commit and returning `<=30` lines (`PASS` or `P0/P1 file:line` defects).
   - **Tier 3 — High-risk red lines** (security/auth boundaries, crypto, concurrency/locks, destructive storage/wire-format changes): Overseer directly inspects those specific diff hunks and invariants.
4. **Tight Stop-Loss Whip Loop (max 1–2 whips + Handoff Relay)**:
   - If verification finds defects, call `codex_whip(job_id, session_id, prompt)` with exact evidence (`file:line`, failing command output tail, acceptance criteria).
   - **Hard cap: at most 1–2 rework rounds (`whip_count <= 2`)**. Do not keep coding inside a bloated 150k+ token session: if still stuck after 2 whips, either take over and fix the root cause directly, or use a **Handoff Relay** — send one final short turn instructing the stuck worker to stop editing files and output a `<=25`-line handoff summary (completed changes, ruled-out dead ends, exact failing `file:line`/error, and next entry point), then feed that compact handoff into a **fresh** `codex_dispatch` session.
5. **Handoff**: Summarize what changed, whip count used, and verification tier/results.
