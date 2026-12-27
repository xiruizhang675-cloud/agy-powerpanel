import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const targetDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'agy-powerpanel');

const filesToCopy = [
  'plugin.json',
  'mcp_config.json',
  'hooks.json',
  'README.md',
  'assets/logo.svg',
  'skills/powerpanel/SKILL.md',
  'dist/mcp-server.mjs',
  'dist/hook-collector.mjs',
  'dist/app.html',
];

fs.mkdirSync(targetDir, { recursive: true });

for (const rel of filesToCopy) {
  const src = path.join(rootDir, rel);
  if (!fs.existsSync(src)) {
    if (rel === 'README.md') continue;
    throw new Error(`Missing build artifact: ${src}`);
  }
  const dest = path.join(targetDir, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

console.log(`[agy-powerpanel] Deployed to ${targetDir}`);
