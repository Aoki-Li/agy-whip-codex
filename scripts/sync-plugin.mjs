import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sourceDir = path.resolve(__dirname, "..");
const targetDir = process.env.AGY_PLUGIN_TARGET ||
  path.join(os.homedir(), ".gemini", "config", "plugins", "agy-whip-codex");

const resolvedSource = fs.realpathSync(sourceDir);
if (fs.existsSync(targetDir) && fs.realpathSync(targetDir) === resolvedSource) {
  console.log(`Target is already linked to source: ${targetDir} -> ${resolvedSource}`);
  process.exit(0);
}

fs.mkdirSync(path.dirname(targetDir), { recursive: true });
fs.rmSync(targetDir, { recursive: true, force: true });
fs.cpSync(sourceDir, targetDir, {
  recursive: true,
  filter: (src) => path.basename(src) !== ".git",
});
console.log(`Synced plugin to ${targetDir}`);
