import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function resolveStateDir(explicitDataDir?: string): string {
  const base =
    explicitDataDir ||
    process.env.PLUGIN_DATA ||
    path.join(os.homedir(), '.gemini', 'config', 'plugins', 'agy-powerpanel', '.state');
  fs.mkdirSync(base, { recursive: true });
  return base;
}

export function getServerInfoPath(stateDir: string): string {
  return path.join(stateDir, 'server.json');
}

export function getEventsLogPath(stateDir: string): string {
  return path.join(stateDir, 'events.jsonl');
}

export function getSettingsPath(stateDir: string): string {
  return path.join(stateDir, 'settings.json');
}
