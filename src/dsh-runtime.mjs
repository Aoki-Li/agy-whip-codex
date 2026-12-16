import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  collectGitInfo,
  killProcessTree,
  killProcessTreeSync,
  sliceTailSurrogateSafe,
} from "./codex-runtime.mjs";
import {
  MAX_LINE_BYTES,
  MAX_STORED_RESPONSE_CHARS,
  addJobEvent,
  createJobStore,
  finishJobRecord,
} from "./job-store.mjs";

const DEEPSEEK_DSH_EFFORTS = ["off", "low", "high", "max"];
const DEEPSEEK_DSH_EFFORT_SET = new Set(DEEPSEEK_DSH_EFFORTS);
const DSH_EFFORTS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const DSH_EFFORT_SET = new Set(DSH_EFFORTS);

const DEFAULT_DSH_MODELS = [
  { id: "deepseek-v4-pro", displayName: "DeepSeek-V4-Pro", provider: "deepseek-account", efforts: DEEPSEEK_DSH_EFFORTS },
  { id: "deepseek-flash", displayName: "DeepSeek-V4.1-Flash", provider: "deepseek-account", efforts: DEEPSEEK_DSH_EFFORTS },
  { id: "gpt-6.2-astra", displayName: "GPT-6.2 Astra", provider: "openai-codex", efforts: DSH_EFFORTS },
  { id: "gpt-6.2-sol", displayName: "GPT-6.2 Sol", provider: "openai-codex", efforts: DSH_EFFORTS },
  { id: "gpt-6.1-terra", displayName: "GPT-6.1 Terra", provider: "openai-codex", efforts: DSH_EFFORTS },
  { id: "glm-5.3", displayName: "GLM-5.3", provider: "zai", efforts: DSH_EFFORTS },
];

const FALLBACK_PI_AI_YAML = [
  "- id: llm-pi-ai",
  '  name: "@deepseek-ai/dsh-llm-pi-ai"',
  "  config:",
  "    providers:",
  "      openai-codex:",
  "        models:",
  "          - id: gpt-6.2-sol",
  "            name: GPT-6.2 Sol",
  "            contextWindow: 500000",
  "            maxTokens: 128000",
  "          - id: gpt-6.2-astra",
  "            name: GPT-6.2 Astra",
  "            contextWindow: 272000",
  "            maxTokens: 128000",
  "          - id: gpt-6.1-terra",
  "            name: GPT-6.1 Terra",
  "            contextWindow: 500000",
  "            maxTokens: 128000",
].join("\n");

function desktopPatchPath() {
  return path.join(os.homedir(), ".dsh", "profiles", "desktop", "cordis.patch.yml");
}

function unquoteYamlScalar(raw) {
  const trimmed = String(raw ?? "").trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parsePiAiModelsFromBlock(yamlBlock) {
  const lines = yamlBlock.split(/\r?\n/);
  const models = [];
  let inProviders = false;
  let providersIndent = -1;
  let currentProvider = "";
  let providerIndent = -1;
  let inModels = false;
  let modelsIndent = -1;
  let currentModel = null;
  let inEfforts = false;
  let effortsIndent = -1;

  const flushModel = () => {
    if (currentModel?.id) {
      const parsedEfforts = currentModel.efforts?.length ? currentModel.efforts : DSH_EFFORTS;
      models.push({
        id: currentModel.id,
        displayName: currentModel.name || currentModel.id,
        provider: currentModel.provider,
        efforts: parsedEfforts,
      });
    }
    currentModel = null;
    inEfforts = false;
    effortsIndent = -1;
  };

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trimStart().startsWith("#")) continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    const trimmed = rawLine.trim();

    if (!inProviders) {
      if (/^providers:\s*$/.test(trimmed)) {
        inProviders = true;
        providersIndent = indent;
      }
      continue;
    }

    if (indent <= providersIndent) {
      flushModel();
      break;
    }

    if (providerIndent === -1 || indent <= providerIndent) {
      flushModel();
      const provMatch = /^([A-Za-z0-9_.-]+):\s*$/.exec(trimmed);
      if (provMatch) {
        providerIndent = indent;
        currentProvider = provMatch[1];
        inModels = false;
        modelsIndent = -1;
      }
      continue;
    }

    if (!inModels || indent <= modelsIndent) {
      if (/^models:\s*$/.test(trimmed)) {
        inModels = true;
        modelsIndent = indent;
      } else if (inModels && indent <= modelsIndent) {
        flushModel();
        inModels = false;
      }
      continue;
    }

    const idMatch = /^-\s+id:\s*(.+)$/.exec(trimmed);
    if (idMatch) {
      flushModel();
      currentModel = { id: unquoteYamlScalar(idMatch[1]), provider: currentProvider, efforts: [] };
      continue;
    }
    if (currentModel) {
      if (inEfforts) {
        if (indent > effortsIndent) {
          const effortKeyMatch = /^([a-z0-9_-]+)\s*:/i.exec(trimmed);
          if (effortKeyMatch) {
            const key = effortKeyMatch[1].toLowerCase();
            if (DSH_EFFORT_SET.has(key) && !currentModel.efforts.includes(key)) {
              currentModel.efforts.push(key);
            }
          }
          continue;
        }
        inEfforts = false;
        effortsIndent = -1;
      }
      if (/^reasoningEfforts:\s*$/.test(trimmed)) {
        inEfforts = true;
        effortsIndent = indent;
        continue;
      }
      const nameMatch = /^name:\s*(.+)$/.exec(trimmed);
      if (nameMatch) currentModel.name = unquoteYamlScalar(nameMatch[1]);
    }
  }
  flushModel();
  return models;
}

function readDesktopPiAiOverlay() {
  const filePath = desktopPatchPath();
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split(/\r?\n/);
    const startIdx = lines.findIndex((line) => /^-\s+id:\s*llm-pi-ai(?:\s|$)/.test(line));
    if (startIdx < 0) return null;
    let endIdx = lines.length;
    for (let i = startIdx + 1; i < lines.length; i++) {
      if (/^-\s+/.test(lines[i])) {
        endIdx = i;
        break;
      }
    }
    const yamlBlock = lines.slice(startIdx, endIdx).join("\n").trimEnd();
    if (!yamlBlock) return null;
    return { yamlBlock, models: parsePiAiModelsFromBlock(yamlBlock) };
  } catch {
    return null;
  }
}

function loadDshModels() {
  const overlay = readDesktopPiAiOverlay();
  const byId = new Map();
  for (const item of DEFAULT_DSH_MODELS) {
    byId.set(item.id, { ...item });
  }
  if (overlay?.models?.length) {
    for (const item of overlay.models) {
      if (!item.id) continue;
      const existing = byId.get(item.id);
      if (!existing) {
        byId.set(item.id, item);
      } else if (!existing.provider && item.provider) {
        existing.provider = item.provider;
      }
    }
  }
  return [...byId.values()];
}

function inferDshProvider(model, explicitProvider) {
  if (typeof explicitProvider === "string" && explicitProvider.trim()) {
    return explicitProvider.trim();
  }
  const normalized = String(model || "").trim();
  if (normalized) {
    const known = loadDshModels().find((m) => m.id === normalized);
    if (known?.provider) return known.provider;
  }
  if (/^deepseek-/i.test(normalized)) return "deepseek-account";
  if (/^glm-/i.test(normalized)) return "zai";
  return "openai-codex";
}

function mapDshReasoningEffort(effort, provider) {
  const raw = String(effort || "").trim().toLowerCase();
  if (provider === "deepseek-account") {
    if (DEEPSEEK_DSH_EFFORT_SET.has(raw)) return raw;
    if (raw === "none") return "off";
    if (raw === "minimal") return "low";
    if (raw === "medium" || raw === "persistent") return "high";
    if (raw === "xhigh" || raw === "ultra") return "max";
    return "high";
  }
  if (DSH_EFFORT_SET.has(raw)) return raw;
  if (raw === "none") return "off";
  if (raw === "ultra") return "max";
  if (raw === "persistent") return "high";
  return "high";
}

function resolveDshLaunchSpec() {
  const override = process.env.DSH_BINARY_PATH?.trim();
  if (override && fs.existsSync(override)) {
    if (process.platform === "win32" && /\.(?:cmd|bat)$/i.test(override)) {
      return { command: override, prefixArgs: [], env: { ...process.env }, shell: true };
    }
    return { command: override, prefixArgs: [], env: { ...process.env }, shell: false };
  }

  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    const appDir = path.join(localAppData, "Programs", "DeepSeek Harness");
    const exePath = path.join(appDir, "DeepSeek Harness.exe");
    const asarPath = path.join(appDir, "resources", "app.asar");
    if (fs.existsSync(exePath) && fs.existsSync(asarPath)) {
      const cliJs = path.join(asarPath, "dsh", "node_modules", "@deepseek-ai", "dsh-desktop-host", "lib", "cli.js");
      return {
        command: exePath,
        prefixArgs: ["--expose-internals", cliJs],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        shell: false,
      };
    }

    const dshCmd = path.join(appDir, "resources", "runtime", "cli", "bin", "dsh.cmd");
    if (fs.existsSync(dshCmd)) {
      return { command: dshCmd, prefixArgs: [], env: { ...process.env }, shell: true };
    }
  }

  return { command: "dsh", prefixArgs: [], env: { ...process.env }, shell: process.platform === "win32" };
}

function buildDshPatchYaml(job, { pluginRoot, dataDir }) {
  const cleanExitPath = path.join(pluginRoot, "scripts", "dsh-clean-exit.mjs").replace(/\\/g, "/");
  const provider = inferDshProvider(job.model, job.provider);
  const effort = mapDshReasoningEffort(job.reasoningEffort, provider);
  const overlay = readDesktopPiAiOverlay();
  const piAiBlock = overlay?.yamlBlock || FALLBACK_PI_AI_YAML;

  const lines = [
    "- id: authorization",
    "  disabled: false",
    "- id: credentials",
    "  disabled: false",
    "- id: deepseek-account",
    "  disabled: false",
    "- id: session-telemetry-otel",
    "  disabled: true",
    "- insert:",
    "    - id: headless-clean-exit",
    `      name: ${JSON.stringify(cleanExitPath)}`,
  ];

  if (job.enableBoard && job.sessionId) {
    const boardScript = path.join(pluginRoot, "scripts", "board-mcp.mjs").replace(/\\/g, "/");
    const mcpArgs = [
      boardScript,
      "--data-dir", dataDir,
      "--session-id", job.sessionId,
      "--agent-name", job.agentName,
      "--job-id", job.jobId,
    ];
    lines.push(
      "    - id: mcp-manager",
      '      name: "@deepseek-ai/dsh-mcp-manager"',
      "      config:",
      "        servers:",
      "          overseer_board:",
      "            transport: stdio",
      `            command: ${JSON.stringify(process.execPath)}`,
      "            args:",
      ...mcpArgs.map((arg) => `              - ${JSON.stringify(arg)}`),
      "            enabled: true",
      "            startupTimeoutMs: 15000",
      "            toolCallTimeoutMs: 60000"
    );
  }

  lines.push(
    "- id: agent-default-model",
    '  name: "@deepseek-ai/dsh-agent-default-model"',
    "  config:",
    `    provider: ${JSON.stringify(provider)}`,
    `    model: ${JSON.stringify(job.model)}`,
    `    reasoningEffort: ${JSON.stringify(effort)}`,
    piAiBlock
  );

  return lines.join("\n") + "\n";
}

function buildDshPrompt(job, prompt) {
  if (job.threadId) return prompt;
  const sections = [
    "Output discipline: Prefer targeted file/line reads over dumping large files. " +
    "Keep your final reply concise (<=30 lines for implementation tasks: changed files, verification results, and open risks; " +
    "for read-only reviews, list prioritized findings with exact file:line references). Do not paste large code blocks or raw command logs unless explicitly requested.",
  ];
  if (job.developerInstructions?.trim()) {
    sections.push(job.developerInstructions.trim());
  }
  if (job.enableBoard && job.sessionId) {
    sections.push(
      `Your role in this conversation is ${JSON.stringify(job.agentName)}. ` +
      "Use the overseer_board MCP tools (`mcp__overseer_board__board_read`, `mcp__overseer_board__board_post`, `mcp__overseer_board__board_pin`) " +
      "to read shared contracts, pin decisions, and post contract, handoff, question, blocker, or review messages. " +
      "Use role names as targets and address urgent requests to `overseer`."
    );
  }
  if (!sections.length) return prompt;
  return `${sections.join("\n\n")}\n\n---\n\n${prompt}`;
}

function describeDshToolCall(msg) {
  const tool = String(msg?.tool || "tool");
  const lower = tool.toLowerCase();
  const input = msg?.input && typeof msg.input === "object" && !Array.isArray(msg.input) ? msg.input : {};
  if (/pwsh|bash|shell|exec|command/.test(lower)) {
    const cmd = input.command || input.cmd || input.script || "";
    return { type: "cmd", text: cmd ? `$ ${String(cmd).slice(0, 950)}` : `calling ${tool}` };
  }
  if (/write|edit|patch|delete_file|create_file/.test(lower)) {
    const target = input.path || input.file || input.target || "";
    return { type: "patch", text: `${tool}${target ? `: ${target}` : ""}` };
  }
  if (/grep|glob|search|find|web_fetch|web_search/.test(lower)) {
    const q = input.query || input.pattern || input.url || input.path || "";
    return { type: "search", text: `${tool}${q ? `: ${String(q).slice(0, 300)}` : ""}` };
  }
  const keys = Object.keys(input).slice(0, 10).join(", ");
  return { type: "tool", text: `call: ${tool}${keys ? ` [args: ${keys}]` : ""}` };
}

class DshHeadlessClient {
  constructor({ version, pluginRoot, dataDir, onEvent, onProgress, onFinalize } = {}) {
    this.version = version;
    this.pluginRoot = pluginRoot;
    this.dataDir = dataDir;
    this.onEvent = onEvent;
    this.onProgress = onProgress;
    this.onFinalize = onFinalize;
    this.activeJob = null;
    this.activeChild = null;
    this.terminatingChildren = new Set();
  }

  emitEvent(job, type, text, immediate = false) {
    addJobEvent(job, type, text);
    try {
      Promise.resolve(this.onEvent?.(job, type, text)).catch(() => {});
      Promise.resolve(this.onProgress?.(job, { immediate })).catch(() => {});
    } catch {
      // Best-effort event reporting
    }
  }

  async applySandboxCeiling(job) {
    this.store ??= createJobStore({
      dataDir: this.dataDir,
      instanceId: "inst_" + process.pid + "_" + crypto.randomBytes(8).toString("hex"),
    });
    const { sandbox } = this.store.enforceSandbox(job.sandbox);
    if (sandbox === job.sandbox) return;
    job.sandbox = sandbox;
    const text = "侧边栏安全锁已降级为 " + sandbox;
    addJobEvent(job, "sandbox", text);
    await this.onEvent?.(job, "sandbox", text);
    await this.onProgress?.(job, { immediate: true });
  }

  async runSingleTurn(job, prompt) {
    if (job.status !== "running") return job;
    if (this.activeJob) throw new Error("This DSH runner client is already running a turn.");
    this.activeJob = job;

    let patchPath;
    let finalMsg = null;
    let exitCode = null;
    let spawnError = null;
    let stderrTail = "";
    let lineOverflowError = null;

    try {
      if (!job.cancelRequested) {
        await this.applySandboxCeiling(job);
      }
      if (!job.cancelRequested) {
        const turnsDir = path.join(this.dataDir, "turns");
        fs.mkdirSync(turnsDir, { recursive: true, mode: 0o700 });
        patchPath = path.join(
          turnsDir,
          `dsh-patch.${job.jobId}.w${job.whipCount}.${crypto.randomBytes(6).toString("hex")}.yml`
        );
        fs.writeFileSync(patchPath, buildDshPatchYaml(job, {
          pluginRoot: this.pluginRoot,
          dataDir: this.dataDir,
        }), { encoding: "utf8", mode: 0o600 });

        const spec = resolveDshLaunchSpec();
        const cliArgs = [
          ...spec.prefixArgs,
          "--profile", "headless",
          "--patch", patchPath,
          "--permission-mode", job.sandbox,
          "--approval-policy", "never",
          "--json",
        ];
        if (job.threadId) {
          cliArgs.push("--session-id", job.threadId);
        }
        if (job.worktreePath && job.originRepoRoot && job.sandbox === "workspace-write") {
          cliArgs.push("--add-dir", path.join(job.originRepoRoot, ".git"));
        }

        const effectivePrompt = buildDshPrompt(job, prompt);
        job._turnStreamText = "";
        job._turnError = undefined;

        await new Promise((resolve) => {
          const child = spawn(spec.command, cliArgs, {
            cwd: job.cwd || process.cwd(),
            env: spec.env,
            stdio: ["pipe", "pipe", "pipe"],
            windowsHide: true,
            shell: spec.shell,
          });
          this.activeChild = child;
          let stdoutBuf = "";
          let settled = false;

          const finish = () => {
            if (settled) return;
            settled = true;
            if (this.activeChild === child) this.activeChild = null;
            resolve();
          };

          const processLine = (rawLine) => {
            const trimmed = rawLine.trim();
            if (!trimmed) return;
            let msg;
            try {
              msg = JSON.parse(trimmed);
            } catch {
              return;
            }
            if (!msg || typeof msg !== "object") return;

            if (msg.type === "session" && typeof msg.sessionId === "string" && msg.sessionId.trim()) {
              if (!job.threadId) {
                job.threadId = msg.sessionId.trim();
                Promise.resolve(this.onProgress?.(job, { immediate: true })).catch(() => {});
              }
              return;
            }
            if (msg.type === "thinking" && typeof msg.text === "string" && msg.text.trim()) {
              this.emitEvent(job, "think", msg.text);
              return;
            }
            if (msg.type === "text" && typeof msg.text === "string" && msg.text) {
              const prev = job._turnStreamText || "";
              job._turnStreamText = sliceTailSurrogateSafe(
                prev ? `${prev}${msg.text}` : msg.text,
                MAX_STORED_RESPONSE_CHARS
              );
              job.lastResponse = job._turnStreamText;
              this.emitEvent(job, "delta", msg.text);
              return;
            }
            if (msg.type === "tool_call") {
              const desc = describeDshToolCall(msg);
              this.emitEvent(job, desc.type, desc.text);
              return;
            }
            if (msg.type === "tool_result") {
              if (msg.isError || (msg.status && msg.status !== "completed")) {
                const detail = typeof msg.result === "string" ? msg.result.slice(0, 400) : msg.status || "failed";
                this.emitEvent(job, "error", `${msg.tool || "tool"}: ${detail}`);
              }
              return;
            }
            if (msg.type === "error") {
              const errText = msg.error?.message || msg.message || JSON.stringify(msg);
              job._turnError = String(errText);
              this.emitEvent(job, "error", job._turnError);
              return;
            }
            if (msg.type === "final") {
              finalMsg = msg;
              if (typeof msg.sessionId === "string" && msg.sessionId.trim() && !job.threadId) {
                job.threadId = msg.sessionId.trim();
              }
              if (typeof msg.text === "string" && msg.text.trim()) {
                job.lastResponse = sliceTailSurrogateSafe(msg.text, MAX_STORED_RESPONSE_CHARS);
              }
            }
          };

          child.stdout.setEncoding("utf8");
          child.stdout.on("data", (chunk) => {
            if (lineOverflowError) return;
            stdoutBuf += chunk;
            const lines = stdoutBuf.split(/\r?\n/);
            stdoutBuf = lines.pop() ?? "";
            if (Buffer.byteLength(stdoutBuf, "utf8") > MAX_LINE_BYTES ||
                lines.some((line) => Buffer.byteLength(line, "utf8") > MAX_LINE_BYTES)) {
              lineOverflowError = new Error("dsh headless 输出单行超过 4 MiB 上限");
              killProcessTree(child);
              return;
            }
            for (const line of lines) processLine(line);
          });

          child.stderr.setEncoding("utf8");
          child.stderr.on("data", (chunk) => {
            stderrTail = sliceTailSurrogateSafe(stderrTail + chunk, 4000);
          });

          child.once("error", (err) => {
            spawnError = err;
            finish();
          });

          child.once("close", (code) => {
            exitCode = code;
            if (stdoutBuf.trim() && !lineOverflowError) {
              processLine(stdoutBuf);
              stdoutBuf = "";
            }
            finish();
          });

          try {
            child.stdin.on("error", () => {});
            child.stdin.end(effectivePrompt, "utf8");
          } catch {
            // Ignore stdin write errors if process already exited
          }
        });
      }
    } catch (failure) {
      spawnError = failure;
    } finally {
      if (patchPath) {
        try {
          fs.rmSync(patchPath, { force: true });
        } catch {
          // Best-effort temp patch cleanup
        }
      }
    }

    const git = await collectGitInfo(job.cwd, job.worktreeBase).catch(() => null);
    if (git) Object.assign(job, git);

    let status;
    let error;
    let eventType;
    let eventText;

    const finalKind = finalMsg?.reason?.kind;
    if (job.cancelRequested) {
      status = "aborted";
      eventType = "abort";
      error = job.cancelReason || "任务已被中止";
    } else if (spawnError || lineOverflowError) {
      status = "failed";
      eventType = "error";
      error = (spawnError || lineOverflowError).message;
    } else if (exitCode === 0 && (!finalKind || finalKind === "completed") && !job._turnError) {
      status = "completed";
      eventType = "done";
      eventText = job.whipCount > 0 ? "第 " + job.whipCount + " 鞭返工完成，等待复查" : "任务执行完成，等待验收";
    } else {
      status = "failed";
      eventType = "error";
      error = finalMsg?.reason?.message ||
        job._turnError ||
        (stderrTail.trim() ? stderrTail.trim().slice(-1200) : "") ||
        `dsh headless exited with code=${exitCode} status=${finalKind || "unknown"}`;
    }

    eventText ??= error;
    finishJobRecord(job, status, error, eventType, eventText);
    try {
      await this.onEvent?.(job, eventType, eventText);
    } finally {
      await this.onFinalize?.(job, status, error, eventType, eventText);
      this.activeJob = null;
    }
    return job;
  }

  async requestInterrupt(job, reason = "Cancelled by user") {
    if (!job || job.status !== "running") {
      return { ok: true, message: "任务 " + (job?.jobId || "") + " 当前未在运行" };
    }
    if (this.activeJob && this.activeJob !== job) {
      return { ok: false, message: "任务 " + job.jobId + " 由另一 Runner 运行" };
    }
    if (!job.cancelRequested) {
      job.cancelRequested = true;
      job.cancelReason = reason;
      this.emitEvent(job, "abort", "正在请求中止: " + reason, true);
    }
    const child = this.activeChild;
    if (child && !this.terminatingChildren.has(child)) {
      this.terminatingChildren.add(child);
      killProcessTree(child, () => this.terminatingChildren.delete(child));
    }
    return { ok: true, message: "已向 DSH 发送中断指令 (" + job.jobId + ")" };
  }

  dispose(reason = "Disposed", synchronous = false) {
    const child = this.activeChild;
    this.activeChild = null;
    if (this.activeJob && !this.activeJob.cancelRequested) {
      this.activeJob.cancelRequested = true;
      this.activeJob.cancelReason = reason;
    }
    if (!child) return;
    if (synchronous) {
      killProcessTreeSync(child);
      return;
    }
    return new Promise((resolve) => {
      killProcessTree(child, resolve);
    });
  }
}

export {
  DEEPSEEK_DSH_EFFORTS,
  DEFAULT_DSH_MODELS,
  DSH_EFFORTS,
  DshHeadlessClient,
  buildDshPatchYaml,
  inferDshProvider,
  loadDshModels,
  mapDshReasoningEffort,
  resolveDshLaunchSpec,
};
