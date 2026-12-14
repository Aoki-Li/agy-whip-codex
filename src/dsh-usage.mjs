import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEEPSEEK_BALANCE_URL = "https://api.deepseek.com/user/balance";
const LEDGER_UNIT_SCALE = 1e8;
const STALE_AFTER_MS = 5 * 60_000;
const AUTO_REFRESH_INTERVAL_MS = 60_000;
const MANUAL_COOLDOWN_MS = 3_000;

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function finiteNumber(value) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function timestamp(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function beijingDay(nowMs = Date.now()) {
  return new Date(nowMs + 8 * 3600_000).toISOString().slice(0, 10);
}

export function resolveDshHome(env = process.env) {
  const custom = typeof env?.DSH_HOME === "string" ? env.DSH_HOME.trim() : "";
  return custom || path.join(os.homedir(), ".dsh");
}

function unquoteScalar(raw) {
  const trimmed = String(raw ?? "").trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      const parsed = JSON.parse(trimmed);
      return typeof parsed === "string" ? parsed.trim() : "";
    } catch {
      return trimmed.slice(1, -1).trim();
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed.replace(/\s+#.*$/, "").trim();
}

export function parseDeepSeekApiKeyFromCredentials(yamlText) {
  for (const rawLine of String(yamlText ?? "").split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^DEEPSEEK_API_KEY\s*:\s*(.+)$/.exec(trimmed);
    if (!match) continue;
    const value = unquoteScalar(match[1]);
    if (value && value !== "null" && value !== "~") return value;
  }
  return null;
}

export function readDeepSeekApiKey({ dshHome = resolveDshHome(), env = process.env } = {}) {
  const envKey = typeof env?.DEEPSEEK_API_KEY === "string" ? env.DEEPSEEK_API_KEY.trim() : "";
  if (envKey) return envKey;
  const credPath = path.join(dshHome, ".credentials.yaml");
  try {
    const stat = fs.statSync(credPath);
    if (!stat.isFile() || stat.size > 256 * 1024) return null;
    return parseDeepSeekApiKeyFromCredentials(fs.readFileSync(credPath, "utf8"));
  } catch {
    return null;
  }
}

function pickBook(accounting) {
  const books = accounting?.books;
  if (!books || typeof books !== "object" || Array.isArray(books)) return null;
  if (typeof accounting.active === "string" && books[accounting.active]) {
    return books[accounting.active];
  }
  const values = Object.values(books).filter((b) => b && typeof b === "object");
  return values.find((b) => String(b.currency || "").toUpperCase() === "CNY") ?? values[0] ?? null;
}

export function readDshWhaleLedger({ dshHome = resolveDshHome(), nowMs = Date.now() } = {}) {
  const candidates = [
    path.join(dshHome, ".dshw-usage.json"),
    path.join(dshHome, "profiles", "web", ".dshw-usage.json"),
  ];
  const today = beijingDay(nowMs);
  for (const filePath of candidates) {
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size > 16 * 1024 * 1024) continue;
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;

      const book = pickBook(raw.accounting);
      const currency = String(book?.currency || "CNY").toUpperCase();
      const todayRec = book?.days?.[today];
      const topDate = typeof raw.date === "string" ? raw.date.trim() : "";

      if (todayRec && typeof todayRec === "object") {
        const balance = finiteNumber(todayRec.lastUnits) !== null
          ? roundMoney(todayRec.lastUnits / LEDGER_UNIT_SCALE)
          : finiteNumber(raw.lastBalance);
        const todayUsage = finiteNumber(todayRec.debitUnits) !== null
          ? roundMoney(todayRec.debitUnits / LEDGER_UNIT_SCALE)
          : (topDate === today ? finiteNumber(raw.todayUsage) : 0);
        const updatedAtMs = timestamp(todayRec.lastAt) ?? stat.mtimeMs;
        if (balance !== null || todayUsage !== null) {
          return {
            sameDay: true,
            date: today,
            currency,
            balance,
            todayUsage: todayUsage ?? 0,
            updatedAtMs,
          };
        }
      }

      if (topDate === today) {
        const balance = finiteNumber(raw.lastBalance);
        const todayUsage = finiteNumber(raw.todayUsage);
        if (balance !== null || todayUsage !== null) {
          return {
            sameDay: true,
            date: today,
            currency,
            balance,
            todayUsage: todayUsage ?? 0,
            updatedAtMs: stat.mtimeMs,
          };
        }
      }

      const lastBalance = finiteNumber(raw.lastBalance);
      if (lastBalance !== null) {
        return {
          sameDay: false,
          date: topDate || null,
          currency,
          balance: lastBalance,
          todayUsage: 0,
          updatedAtMs: stat.mtimeMs,
        };
      }
    } catch {
      // Ignore unreadable or temporarily locked ledger candidates.
    }
  }
  return null;
}

function pickBalanceInfo(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const valid = list.filter((item) => item && finiteNumber(item.total_balance) !== null);
  if (valid.length === 0) return null;
  const cnyNonZero = valid.find((item) => String(item.currency || "").toUpperCase() === "CNY" && Number(item.total_balance) > 0);
  if (cnyNonZero) return cnyNonZero;
  const nonZero = valid.find((item) => Number(item.total_balance) > 0);
  if (nonZero) return nonZero;
  return valid.find((item) => String(item.currency || "").toUpperCase() === "CNY") ?? valid[0];
}

export async function fetchDeepSeekBalance({ apiKey, fetchImpl = globalThis.fetch, timeoutMs = 8_000 }) {
  if (!apiKey) return { ok: false, code: "NO_KEY", error: "未配置 DEEPSEEK_API_KEY" };
  let response;
  try {
    response = await fetchImpl(DEEPSEEK_BALANCE_URL, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { ok: false, code: "NETWORK", error: `请求 DeepSeek 余额接口失败: ${error?.message || String(error)}` };
  }
  if (!response.ok) {
    return { ok: false, code: "HTTP", statusCode: response.status, error: `DeepSeek 余额接口返回 HTTP ${response.status}` };
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, code: "PARSE", error: "DeepSeek 余额接口返回格式无效" };
  }
  const info = pickBalanceInfo(payload?.balance_infos);
  if (!info) {
    return { ok: false, code: "SHAPE", error: "DeepSeek 余额接口未返回有效余额字段" };
  }
  return {
    ok: true,
    totalBalance: roundMoney(Number(info.total_balance)),
    grantedBalance: finiteNumber(info.granted_balance) !== null ? roundMoney(Number(info.granted_balance)) : null,
    toppedUpBalance: finiteNumber(info.topped_up_balance) !== null ? roundMoney(Number(info.topped_up_balance)) : null,
    currency: String(info.currency || "CNY").toUpperCase(),
    observedAtMs: Date.now(),
  };
}

function sanitizeCache(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return {
    date: typeof raw.date === "string" ? raw.date : null,
    currency: typeof raw.currency === "string" && raw.currency.trim() ? raw.currency.trim().toUpperCase() : "CNY",
    openingBalance: finiteNumber(raw.openingBalance),
    lastBalance: finiteNumber(raw.lastBalance),
    todayUsage: finiteNumber(raw.todayUsage),
    grantedBalance: finiteNumber(raw.grantedBalance),
    toppedUpBalance: finiteNumber(raw.toppedUpBalance),
    observedAtMs: timestamp(raw.observedAtMs),
    lastAttemptAtMs: timestamp(raw.lastAttemptAtMs),
    lastError: typeof raw.lastError === "string" && raw.lastError ? raw.lastError : null,
  };
}

export function createDshUsageTracker({
  dataDir,
  instanceId,
  dshHome = resolveDshHome(),
  env = process.env,
  fetchImpl = globalThis.fetch,
}) {
  const cacheFile = path.join(dataDir, "dsh-usage.json");
  let inFlight = null;
  let memoryCache = undefined;

  function readCache() {
    if (memoryCache !== undefined) return memoryCache;
    try {
      const parsed = sanitizeCache(JSON.parse(fs.readFileSync(cacheFile, "utf8")));
      memoryCache = parsed;
      return parsed;
    } catch {
      return null;
    }
  }

  async function saveCache(record) {
    const clean = sanitizeCache(record);
    memoryCache = clean;
    const owner = typeof instanceId === "string" && /^[A-Za-z0-9_-]+$/.test(instanceId) ? instanceId : "tmp";
    const tmp = `${cacheFile}.${owner}.${crypto.randomBytes(8).toString("hex")}.tmp`;
    let created = false;
    try {
      await fs.promises.mkdir(path.dirname(cacheFile), { recursive: true });
      const file = await fs.promises.open(tmp, "wx");
      created = true;
      try {
        await file.writeFile(JSON.stringify(clean, null, 2));
      } finally {
        await file.close();
      }
      await fs.promises.rename(tmp, cacheFile);
    } catch {
      if (created) await fs.promises.rm(tmp, { force: true }).catch(() => {});
    }
  }

  function getDshQuotaView(nowMs = Date.now()) {
    const today = beijingDay(nowMs);
    const ledger = readDshWhaleLedger({ dshHome, nowMs });
    const cache = readCache();
    const cacheSameDay = Boolean(cache && cache.date === today && cache.lastBalance !== null);
    const ledgerSameDay = Boolean(ledger && ledger.sameDay && ledger.balance !== null);

    let balance = null;
    let todayUsage = null;
    let currency = "CNY";
    let updatedAtMs = null;
    let source = null;
    let grantedBalance = null;
    let toppedUpBalance = null;
    let sameDay = false;

    if (ledgerSameDay && cacheSameDay && ledger.currency === cache.currency) {
      sameDay = true;
      currency = ledger.currency;
      grantedBalance = cache.grantedBalance;
      toppedUpBalance = cache.toppedUpBalance;
      const cacheAt = cache.observedAtMs ?? 0;
      const ledgerAt = ledger.updatedAtMs ?? 0;
      if (cacheAt > ledgerAt) {
        balance = cache.lastBalance;
        const extraSpend = cache.lastBalance < ledger.balance ? roundMoney(ledger.balance - cache.lastBalance) : 0;
        todayUsage = roundMoney(Math.max(ledger.todayUsage ?? 0, (ledger.todayUsage ?? 0) + extraSpend));
        updatedAtMs = cache.observedAtMs;
        source = "deepseek-api";
      } else {
        balance = ledger.balance;
        todayUsage = ledger.todayUsage;
        updatedAtMs = ledger.updatedAtMs;
        source = "dsh-ledger";
      }
    } else if (ledgerSameDay) {
      sameDay = true;
      currency = ledger.currency;
      balance = ledger.balance;
      todayUsage = ledger.todayUsage;
      updatedAtMs = ledger.updatedAtMs;
      source = "dsh-ledger";
      if (cache && cache.currency === currency) {
        grantedBalance = cache.grantedBalance;
        toppedUpBalance = cache.toppedUpBalance;
      }
    } else if (cacheSameDay) {
      sameDay = true;
      currency = cache.currency;
      balance = cache.lastBalance;
      todayUsage = cache.todayUsage ?? 0;
      grantedBalance = cache.grantedBalance;
      toppedUpBalance = cache.toppedUpBalance;
      updatedAtMs = cache.observedAtMs;
      source = "deepseek-api";
    } else {
      const prevCandidates = [
        ledger && ledger.balance !== null
          ? {
              balance: ledger.balance,
              currency: ledger.currency,
              updatedAtMs: ledger.updatedAtMs ?? 0,
              source: "dsh-ledger",
              grantedBalance: null,
              toppedUpBalance: null,
            }
          : null,
        cache && cache.lastBalance !== null
          ? {
              balance: cache.lastBalance,
              currency: cache.currency,
              updatedAtMs: cache.observedAtMs ?? 0,
              source: "deepseek-api",
              grantedBalance: cache.grantedBalance,
              toppedUpBalance: cache.toppedUpBalance,
            }
          : null,
      ].filter(Boolean);
      prevCandidates.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      if (prevCandidates[0]) {
        balance = prevCandidates[0].balance;
        todayUsage = 0;
        currency = prevCandidates[0].currency;
        updatedAtMs = prevCandidates[0].updatedAtMs || null;
        source = prevCandidates[0].source;
        grantedBalance = prevCandidates[0].grantedBalance;
        toppedUpBalance = prevCandidates[0].toppedUpBalance;
      }
    }

    const hasApiKey = Boolean(readDeepSeekApiKey({ dshHome, env }));
    let status = "unknown";
    if (balance !== null) {
      const isStale = !sameDay || updatedAtMs === null || nowMs - updatedAtMs > STALE_AFTER_MS;
      status = isStale ? "stale" : "available";
    } else if (!hasApiKey && !ledger) {
      status = "unsupported";
    }

    return {
      status,
      date: today,
      currency,
      balance,
      todayUsage,
      grantedBalance,
      toppedUpBalance,
      source,
      updatedAtMs,
      error: status === "available" ? null : (cache?.lastError ?? (!hasApiKey && !ledger ? "未检测到 DeepSeek API Key 或本地账本" : null)),
    };
  }

  async function refresh({ bypassCooldown = false, nowMs = Date.now() } = {}) {
    if (inFlight) return inFlight;
    const prev = readCache();
    const minInterval = bypassCooldown ? MANUAL_COOLDOWN_MS : AUTO_REFRESH_INTERVAL_MS;
    if (!bypassCooldown && prev?.lastAttemptAtMs != null && nowMs - prev.lastAttemptAtMs < minInterval) {
      return { ok: true };
    }
    if (bypassCooldown && prev?.lastAttemptAtMs != null && nowMs - prev.lastAttemptAtMs < MANUAL_COOLDOWN_MS && prev?.observedAtMs === prev?.lastAttemptAtMs) {
      return { ok: true };
    }

    inFlight = (async () => {
      const today = beijingDay(nowMs);
      const ledger = readDshWhaleLedger({ dshHome, nowMs });
      const apiKey = readDeepSeekApiKey({ dshHome, env });
      if (!apiKey) {
        if (ledger?.sameDay && ledger.balance !== null) {
          return { ok: true };
        }
        const message = "未配置 DEEPSEEK_API_KEY 且未找到今日 DSH 本地用量账本";
        await saveCache({
          ...(prev ?? {}),
          lastAttemptAtMs: nowMs,
          lastError: message,
        });
        return { ok: false, error: message };
      }

      const result = await fetchDeepSeekBalance({ apiKey, fetchImpl });
      if (!result.ok) {
        await saveCache({
          ...(prev ?? {}),
          lastAttemptAtMs: nowMs,
          lastError: result.error,
        });
        return { ok: false, error: result.error };
      }

      const liveBalance = result.totalBalance;
      const currency = result.currency;
      let openingBalance = liveBalance;
      let todayUsage = 0;

      if (ledger?.sameDay && ledger.currency === currency && ledger.balance !== null) {
        const extraSpend = liveBalance < ledger.balance ? roundMoney(ledger.balance - liveBalance) : 0;
        todayUsage = roundMoney(Math.max(0, (ledger.todayUsage ?? 0) + extraSpend));
        openingBalance = roundMoney(liveBalance + todayUsage);
      } else if (prev?.date === today && prev.currency === currency && prev.lastBalance !== null) {
        openingBalance = prev.openingBalance ?? prev.lastBalance;
        const delta = liveBalance < prev.lastBalance ? roundMoney(prev.lastBalance - liveBalance) : 0;
        todayUsage = roundMoney(Math.max(0, (prev.todayUsage ?? 0) + delta));
      } else {
        const prevClose = ledger && !ledger.sameDay && ledger.currency === currency && ledger.balance !== null
          ? ledger.balance
          : prev && prev.date !== today && prev.currency === currency && prev.lastBalance !== null
            ? prev.lastBalance
            : null;
        if (prevClose !== null) {
          openingBalance = prevClose;
          todayUsage = liveBalance < prevClose ? roundMoney(prevClose - liveBalance) : 0;
        }
      }

      await saveCache({
        date: today,
        currency,
        openingBalance,
        lastBalance: liveBalance,
        todayUsage,
        grantedBalance: result.grantedBalance,
        toppedUpBalance: result.toppedUpBalance,
        observedAtMs: result.observedAtMs,
        lastAttemptAtMs: result.observedAtMs,
        lastError: null,
      });
      return { ok: true };
    })().finally(() => {
      inFlight = null;
    });

    return inFlight;
  }

  function maybeScheduleRefresh(nowMs = Date.now()) {
    if (inFlight) return;
    const view = getDshQuotaView(nowMs);
    if (view.status === "available" && view.updatedAtMs !== null && nowMs - view.updatedAtMs < AUTO_REFRESH_INTERVAL_MS) {
      return;
    }
    const cache = readCache();
    if (cache?.lastAttemptAtMs !== null && cache?.lastAttemptAtMs !== undefined && nowMs - cache.lastAttemptAtMs < AUTO_REFRESH_INTERVAL_MS) {
      return;
    }
    if (!readDeepSeekApiKey({ dshHome, env })) return;
    void refresh({ bypassCooldown: false, nowMs }).catch(() => {});
  }

  return { getDshQuotaView, refresh, maybeScheduleRefresh };
}
