export type PowerpanelMode = 'telemetry' | 'terminal' | 'ide' | 'swarm';

export type EventStatus = 'running' | 'done' | 'error' | 'idle';

export type ThemeMode = 'dark' | 'light';

export type ColorPalette = 'white' | 'cream' | 'blue' | 'green' | 'pink';

export type SwarmSpeed = 'fast' | 'normal' | 'cinematic';

export type FeedbackBehavior = 'context_and_bubble' | 'context_only';

export interface PowerpanelSettings {
  theme: ThemeMode;
  palette: ColorPalette;
  autoSwitch: boolean;
  debounceMs: number;
  sfxEnabled: boolean;
  crtScanlines: boolean;
  swarmDefaultMode: 'full' | 'incremental';
  swarmSpeed: SwarmSpeed;
  feedbackBehavior: FeedbackBehavior;
}

export const DEFAULT_SETTINGS: PowerpanelSettings = {
  theme: 'dark',
  palette: 'blue',
  autoSwitch: true,
  debounceMs: 1200,
  sfxEnabled: false,
  crtScanlines: true,
  swarmDefaultMode: 'full',
  swarmSpeed: 'normal',
  feedbackBehavior: 'context_and_bubble',
};

export interface PreviewTarget {
  kind: 'file' | 'url' | 'demo';
  value: string;
  label: string;
  updatedAt: number;
  incremental?: boolean;
}

export interface CommandPayload {
  commandLine: string;
  output?: string;
  exitCode?: number;
  cwd?: string;
}

export interface CodeEditHunk {
  before?: string;
  after?: string;
  startLine?: number;
}

export interface CodePayload {
  filePath: string;
  fileName: string;
  language: string;
  action: 'write' | 'edit' | 'read';
  content?: string;
  hunks?: CodeEditHunk[];
  startLine?: number;
}

export interface PowerpanelEvent {
  id: string;
  ts: number;
  hookEvent: string;
  modeHint: PowerpanelMode;
  toolName?: string;
  title: string;
  summary?: string;
  status: EventStatus;
  durationMs?: number;
  command?: CommandPayload;
  code?: CodePayload;
  previewTarget?: PreviewTarget;
  conversationId?: string;
  cwd?: string;
}

export interface PowerpanelState {
  activeMode: PowerpanelMode;
  lastUpdated: number;
  isThinking: boolean;
  thinkingSince: number | null;
  currentStepTitle: string;
  activeCommand: (CommandPayload & { id: string; status: EventStatus; ts: number }) | null;
  activeCode: (CodePayload & { id: string; status: EventStatus; ts: number }) | null;
  activePreview: PreviewTarget;
  recentEvents: PowerpanelEvent[];
  serverPort: number;
  workspacePath?: string;
  settings: PowerpanelSettings;
}

export interface ServerDiscoveryInfo {
  port: number;
  pid: number;
  updatedAt: number;
}

export function inferLanguage(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'javascript';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css';
  if (lower.endsWith('.json') || lower.endsWith('.jsonc')) return 'json';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.sh') || lower.endsWith('.ps1')) return 'shell';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.go')) return 'go';
  return 'plaintext';
}
