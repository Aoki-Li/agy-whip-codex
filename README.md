<div align="center">

<img src="./assets/mascot.png" alt="agy-whip-codex mascot" width="148" />

# agy-whip-codex（Agent 监工 · Codex & DeepSeek Harness 双引擎版）

**让发散的 Gemini 给严谨的 Codex / DeepSeek Harness 写任务书、抽鞭子验收。**  
面向 **Google Antigravity + OpenAI Codex + DeepSeek Harness (DSH)** 的轻量原生双引擎监工插件。

**简体中文** · [English](./README.en.md)

[![Upstream: kingrichsound/agy-whip-codex](https://img.shields.io/badge/Upstream-kingrichsound%2Fagy--whip--codex%20v1.5.7-1d4ed8?style=flat-square)](https://github.com/kingrichsound/agy-whip-codex)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2020-339933?style=flat-square)](https://nodejs.org/)
[![Protocol](https://img.shields.io/badge/Runtime-Codex%20%2B%20DSH%20Headless-047857?style=flat-square)](https://openai.com/codex/)
[![License: MIT](https://img.shields.io/badge/License-MIT-047857?style=flat-square)](./LICENSE)

</div>

> [!IMPORTANT]
> **开源署名与上游致谢（Upstream Attribution）**：
> - 本仓库衍生自原作者 **[@kingrichsound](https://github.com/kingrichsound)** 开源的 **[kingrichsound/agy-whip-codex](https://github.com/kingrichsound/agy-whip-codex)**（MIT 协议，保留原作者完整版权声明 [`LICENSE`](./LICENSE)），特此致谢原作者构建的核心架构，以及上游社区贡献者 **[@loosqk](https://github.com/loosqk)**（速度档位 PR #3、孤儿 Worktree 恢复与侧边栏安全清理 PR #4）、**[@cangercat](https://github.com/cangercat)**（`standard` 档位别名 PR #5）与 **[@HamsterKun](https://github.com/HamsterKun)**（Windows AppX Codex 检测 PR #2）。
> - 本 Fork 由 **[@Aoki-Li](https://github.com/Aoki-Li)** 结合日常双引擎需求在 Antigravity（Gemini）协助下维护（仓库地址指向本 Fork 仅用于确保双引擎版克隆安装命令与版本匹配）。

- **纯官方本地协议直连**：Codex 仅调用本机官方 `codex app-server --stdio`，DSH 仅调用本机 `DeepSeek Harness` 无头运行时（`dsh --profile headless`）；**不抓包、不碰第三方反代**，任务与黑板仅存本机 `${PLUGIN_DATA}`。
- **零日常打扰**：不挂常驻 `AGENTS.md` 或 `hooks.json`，不点名 Codex / DSH 时完全隐身；GitHub 版本检查按 6h 缓存（设 `CODEX_OVERSEER_DISABLE_UPDATE_CHECK=1` 可关）。

---

## 本 Fork 新增与增强（由 Antigravity / Gemini 编写）

- **Codex + DeepSeek Harness (DSH) 双引擎混编**：
  - 侧边栏一键切换默认执行引擎（`Codex` / `DSH`），支持按模型名前缀（如 `deepseek-*` / `glm-*`）自动路由到 DSH。
  - 新增 [`src/dsh-runtime.mjs`](./src/dsh-runtime.mjs) 与 [`scripts/dsh-clean-exit.mjs`](./scripts/dsh-clean-exit.mjs)，无缝复用同一套会话级「协作黑板」与 detached Git worktree，支持 Codex 与 DSH 角色并行施工。
- **顶部额度条随引擎实时切换**：
  - 切到 **Codex**：原生展示 5h / 周订阅剩余额度与进度条，点击刷新 Codex 额度。
  - 切到 **DSH**：实时切换为 **DeepSeek 余额与今日用量**（[`src/dsh-usage.mjs`](./src/dsh-usage.mjs)），支持读取本机 `~/.dsh/.dshw-usage.json` 账本，并可直接用 `~/.dsh/.credentials.yaml` 中的 `DEEPSEEK_API_KEY` 请求官方 `https://api.deepseek.com/user/balance` 实时刷新（兼容充值与当日增量消费合并）。
- **思考强度与速度档位精准对齐 + 双引擎独立记忆**：
  - Codex 与 DSH 分别独立保存默认思考强度（`reasoningEffort` / `dshReasoningEffort`），互不串台。
  - DSH 下 DeepSeek 官方模型（`deepseek-flash` / `deepseek-v4-pro`）精确显示 **关闭 · 低 · 高 · Max** 4 档；DSH 下第三方模型自动解析 `cordis.patch.yml` 中的 `reasoningEfforts`。
  - Codex 思考强度按钮对齐桌面端中文与图标：**低 · 中 · 高 · 极高 · Max · Ultra · 🔄 持续**，速度档位标注 **跟随配置 · 标准 · ⚡ 快速**（模型支持时含 **⚡⚡ 超快**），选中任意档位时右侧实时显示一句大白话说明。
- **Codex 桌面端静默隐藏线程**：
  - 派活线程使用 `ambient_suggestions` 来源并在回合结束后自动 `thread/archive`，避免后台监工任务刷屏污染 Codex Desktop 左侧会话列表。
- **Windows 心跳剥离、大文件锁与历史自动压缩加固**：
  - 同步上游 `v1.5.7` 将后台 Runner 的 2 秒存活心跳剥离至独立轻量 `*.hb.json` 文件，消除多任务并发读写 `jobs.json` 风暴与 NTFS 瞬态 `EPERM` 抢锁。
  - `jobs.lock` 默认等待超时加固至 `20s`，历史任务上限收口至 `20` 条并自动压缩旧记录冗长流事件与完整 `diffText`。
- **省 Token 轻上下文监工工作流**：
  - 单任务默认关闭协作黑板（多人并行按需开启），黑板增量读取（`since_seq > 0`）默认免重发置顶契约，支持 `board_clear` 局部清理旧留言/指定契约。
  - 60 分钟无打扰 `fs.watch` 门铃秒醒等待（消除长编译任务每 10–15 分钟冷缓存误唤醒），内置三级轻验收与 2 鞭止损 Handoff 接力规范。
- **孤儿 Worktree 恢复与侧边栏一键安全清理（集成自上游 [@loosqk](https://github.com/loosqk) PR #4）**：
  - 任务详情新增「清理 Worktree」按钮与内联二次确认（区分未提交脏改动与原仓库丢失的孤儿目录），彻底解决孤儿 Worktree 历史记录无法删除的死锁。
- **更名为「Agent 监工」**：
  - 侧边栏入口、标题与提示文案统一更名为 **Agent 监工**；保留 `agy-whip-codex` 目录名与 `open_codex_monitor` / `codex_*` 等内部 MCP 工具名以完全兼容既有会话与 Skill。

---

## 界面预览（上游参考）

<table>
  <tr>
    <th width="50%">浅色模式 · 任务监控与彩色 Git Diff</th>
    <th width="50%">深色模式 · 多轮 Markdown 验收回复</th>
  </tr>
  <tr>
    <td align="center" valign="top">
      <img src="./assets/sidebar-preview.png" alt="浅色模式：剩余额度条、并行任务、工作区指示器与彩色 Git Diff" width="100%" />
    </td>
    <td align="center" valign="top">
      <img src="./assets/preview-dark-markdown.png" alt="深色模式：多轮 Markdown 验收回复与龙语开关" width="100%" />
    </td>
  </tr>
</table>

<div align="center">
  <p><strong>会话级「协作黑板」· 置顶契约与多 Agent 异步留言</strong></p>
  <img src="./assets/preview-board.png" alt="协作黑板：置顶契约与多 Agent 异步留言" width="480" />
</div>

---

## 继承自上游的核心特性

- **抗热重载独立 Runner**：每轮任务由 Double-Fork 独立进程执行，触发宿主重载不误杀在途任务，平时 0 常驻守护进程。
- **工作区指示器 & 彩色 Diff**：卡片并排展示沙箱权限与工作区/Worktree 状态，详情一键复制路径；Diff 文件胶囊点击直开 Antigravity。
- **多轮 Markdown & 一键抽鞭子**：共享 `原文 / MD` 切换（`marked` + `DOMPurify`），保留最近 20 轮回复与派活指令，可顺着原线程打回返工。
- **并行 Worktree & 协作黑板**：支持多角色 detached Git worktree 并行施工、会话隔离黑板置顶契约与 `fs.watch` 事件唤醒。可在侧边栏任务详情中清理独立 Worktree，有未提交改动或原仓库已丢失时需二次确认。
- **单向「龙语」彩蛋（L0–L3）**：底部可选开关，默认 `L0` 关闭；开启后仅作用于发给子代理的指令与黑板，不污染聊天与代码。

---

## 快速安装

**前置要求**：Google Antigravity · Node.js ≥ 20 · Git · 已登录的官方 Codex CLI / Desktop（可用 `CODEX_BINARY_PATH` 指定）和/或 DeepSeek Harness（可用 `DSH_BINARY_PATH` 指定）

### 方式一：直接让 Gemini（Antigravity）帮你装（推荐）

直接在 Antigravity 对话框发一句即可：

> 「帮我安装一下这个 Antigravity 插件：https://github.com/Aoki-Li/agy-whip-codex （git clone 到 `~/.gemini/config/plugins/agy-whip-codex`，然后执行 `npm ci && npm run build:ui`）」

### 方式二：Git 源码构建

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

在 **Customizations** 开启或在右侧辅助栏点击 **`+` → Agent 监工** 即可使用。

---

## 常用口令

平时正常聊天零打扰，需要派活时直接自然语言点名（或 `/codex-overseer`）：

- 「让 codex 实现 xxx，完成后你审一下 git diff 并跑测试验收」
- 「让 dsh 用 `deepseek-flash` 实现这个模块，先在黑板置顶接口契约」
- 「开 worktree 让 codex 和 dsh 并行协作：codex 审架构，dsh 写代码」
- 「用 `xhigh` 强度让 codex 只读 review 一下刚才的改动，找并发边界和潜在 bug」

> **小提示**：手动点 `+` 重开侧边栏时 Antigravity 不会自动透传会话 ID，通过顶部会话下拉框点选或派发一次任务即可自动绑定。

---

<details>
<summary>展开查看项目结构</summary>

```text
./
├── plugin.json / mcp_config.json / package.json / THIRD_PARTY_NOTICES.md
├── assets/                   # 图标、吉祥物与界面预览图
├── src/
│   ├── server.mjs            # 热重载安全 MCP Proxy、双引擎调度与侧边栏接口
│   ├── job-store.mjs         # 原子锁、双引擎设置、历史自动压缩与持久化
│   ├── codex-runtime.mjs     # 官方 codex app-server 客户端、速度档位、静默归档与 Worktree
│   ├── dsh-runtime.mjs       # [Fork] DeepSeek Harness headless 客户端与模型/档位解析
│   ├── dsh-usage.mjs         # [Fork] DeepSeek 余额与今日用量追踪（本地账本 + 官方 API）
│   ├── rate-limits.mjs       # Codex 剩余额度归一化与隐私过滤
│   ├── workspace.mjs         # 跨平台工作区五态与路径缩写
│   ├── worktree-cleanup.mjs  # 独立/孤儿 Worktree 三态安全探测与清理确认引擎
│   ├── update-check.mjs      # SemVer 2.0.0 与 GitHub Releases 静默检查
│   ├── board-store.mjs       # 会话级并发安全黑板
│   ├── dragon-speak.mjs      # 单向龙语（L0–L3）裁剪与去重
│   └── ui/                   # index.html / app.ts / diff.ts / markdown.ts / html.ts
├── scripts/                  # job-runner.mjs / build-ui.mjs / board-mcp.mjs / wait-job.mjs / dsh-clean-exit.mjs / sync-plugin.mjs
└── skills/codex-overseer/    # 按需加载的 SKILL.md 与龙语参考语料
```

</details>

## 致谢与 License

- **上游原作者与主仓库**：[@kingrichsound](https://github.com/kingrichsound) · [kingrichsound/agy-whip-codex](https://github.com/kingrichsound/agy-whip-codex)（[MIT License](./LICENSE)，`Copyright (c) 2026 kingrichsound`）。
- **上游社区贡献致谢**：[@loosqk](https://github.com/loosqk)（PR #3 Codex 速度档位、PR #4 孤儿 Worktree 恢复与侧边栏安全清理）、[@cangercat](https://github.com/cangercat)（PR #5 `standard` 速度档位别名）、[@HamsterKun](https://github.com/HamsterKun)（PR #2 Windows AppX Codex 检测）。
- **本双引擎衍生分支维护**：[@Aoki-Li](https://github.com/Aoki-Li)（由 Antigravity / Gemini 协助开发与实机验证）。
- 龙语规则与语料改编自 [gpt-dragon-speak](https://github.com/2909603024qwj-spec/gpt-dragon-speak)（MIT）；UI 构建期使用 [marked](https://github.com/markedjs/marked) 与 [DOMPurify](https://github.com/cure53/DOMPurify)（详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)）。
- 基于 [MIT License](./LICENSE) 开源。
