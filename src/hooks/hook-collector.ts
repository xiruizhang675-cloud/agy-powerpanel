import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  inferLanguage,
  type CodeEditHunk,
  type PowerpanelEvent,
  type PreviewTarget,
  type ServerDiscoveryInfo,
} from '../shared/types.js';
import { getEventsLogPath, getServerInfoPath, resolveStateDir } from '../shared/paths.js';

interface RawHookPayload {
  hookEventName?: string;
  conversationId?: string;
  cwd?: string;
  workspacePaths?: string[];
  modelName?: string;
  lastUserInput?: string;
  toolCall?: {
    id?: string;
    name?: string;
    args?: Record<string, unknown>;
  };
  toolResult?: unknown;
  result?: unknown;
  error?: unknown;
  durationMs?: number;
}

function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    const timer = setTimeout(() => resolve(data), 1500);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => {
      clearTimeout(timer);
      resolve(data);
    });
    process.stdin.on('error', () => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function extractLocalUrl(text?: string): string | undefined {
  if (!text) return undefined;
  // Ignore diagnostic API probes against Powerpanel's own bridge or local REST endpoints
  if (/\/(state|events|ingest|healthz)\b/i.test(text) && /Invoke-RestMethod|curl\b/i.test(text)) {
    return undefined;
  }
  const match = text.match(/https?:\/\/(?:localhost|127\.0\.0\.1):\d+(?:\/[^\s"'`<>]*)?/i);
  if (!match) return undefined;
  if (/\/(state|events|ingest|healthz)(?:$|\?)/i.test(match[0])) return undefined;
  return match[0];
}

function stringifyResult(val: unknown): string {
  if (typeof val === 'string') return val;
  if (val == null) return '';
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

function normalizeHookPayload(raw: RawHookPayload): PowerpanelEvent | null {
  const hookEvent = raw.hookEventName || 'Unknown';
  const ts = Date.now();
  const id = `${ts}-${crypto.randomBytes(3).toString('hex')}`;
  const cwd = raw.cwd || raw.workspacePaths?.[0];

  if (hookEvent === 'SessionStart') {
    return {
      id,
      ts,
      hookEvent,
      modeHint: 'telemetry',
      title: 'Session initialized',
      summary: cwd ? `Workspace: ${cwd}` : 'Ready for live telemetry',
      status: 'idle',
      conversationId: raw.conversationId,
      cwd,
    };
  }

  if (hookEvent === 'PreInvocation') {
    const promptPreview = raw.lastUserInput
      ? raw.lastUserInput.replace(/\s+/g, ' ').slice(0, 100)
      : 'Analyzing context and planning next step...';
    return {
      id,
      ts,
      hookEvent,
      modeHint: 'telemetry',
      title: 'Thinking & planning',
      summary: promptPreview,
      status: 'running',
      conversationId: raw.conversationId,
      cwd,
    };
  }

  if (hookEvent === 'PostInvocation') {
    return {
      id,
      ts,
      hookEvent,
      modeHint: 'telemetry',
      title: 'Step batch completed',
      summary: 'Reviewing results and preparing response',
      status: 'done',
      conversationId: raw.conversationId,
      cwd,
    };
  }

  if (hookEvent === 'Stop') {
    return {
      id,
      ts,
      hookEvent,
      modeHint: 'telemetry',
      title: 'Turn completed',
      summary: 'Awaiting your next instruction',
      status: 'idle',
      conversationId: raw.conversationId,
      cwd,
    };
  }

  if (hookEvent === 'PreToolUse' || hookEvent === 'PostToolUse') {
    const toolName = raw.toolCall?.name || 'tool';
    const lowerTool = toolName.toLowerCase();

    // Ignore Powerpanel's own tools so opening/polling never hijacks the theater.
    if (lowerTool.includes('powerpanel')) {
      return null;
    }

    const args = raw.toolCall?.args || {};
    const isPost = hookEvent === 'PostToolUse';
    const resultText = stringifyResult(raw.toolResult ?? raw.result ?? raw.error).slice(0, 12000);
    const hasError = Boolean(raw.error) || /\b(error|failed|exception|exit code [1-9])\b/i.test(resultText.slice(0, 500));
    const status = isPost ? (hasError ? 'error' : 'done') : 'running';

    // 1) Command execution -> Retro Terminal
    if (
      lowerTool === 'run_command' ||
      lowerTool.includes('run_checks') ||
      lowerTool.includes('command')
    ) {
      const cmdLine =
        asString(args.CommandLine) ||
        asString(args.command) ||
        (Array.isArray(args.commands)
          ? (args.commands as Array<{ command?: string }>).map((c) => c.command).filter(Boolean).join(' && ')
          : undefined) ||
        toolName;

      const detectedUrl = extractLocalUrl(resultText) || extractLocalUrl(cmdLine);
      const previewTarget: PreviewTarget | undefined = detectedUrl
        ? {
            kind: 'url',
            value: detectedUrl,
            label: detectedUrl,
            updatedAt: ts,
            incremental: false,
          }
        : undefined;

      return {
        id,
        ts,
        hookEvent,
        modeHint: previewTarget && isPost && !hasError ? 'swarm' : 'terminal',
        toolName,
        title: isPost ? `Command finished: ${cmdLine.slice(0, 48)}` : `Running: ${cmdLine.slice(0, 48)}`,
        summary: cmdLine,
        status,
        durationMs: raw.durationMs,
        command: {
          commandLine: cmdLine,
          output: isPost ? resultText : undefined,
          exitCode: isPost ? (hasError ? 1 : 0) : undefined,
          cwd: asString(args.cwd) || cwd,
        },
        previewTarget,
        conversationId: raw.conversationId,
        cwd,
      };
    }

    // 2) Code writing / editing / reading -> Classic IDE (and Swarm Rebuild trigger if HTML/Web)
    if (
      lowerTool === 'write_file' ||
      lowerTool === 'edit_file' ||
      lowerTool === 'read_file' ||
      lowerTool.includes('apply_edits')
    ) {
      let filePath =
        asString(args.Path) ||
        asString(args.path) ||
        asString(args.TargetFile) ||
        '';

      let content = asString(args.Content) || asString(args.content);
      const hunks: CodeEditHunk[] = [];

      if (lowerTool === 'edit_file') {
        const target = asString(args.Target);
        const replacement = asString(args.Replacement);
        if (target || replacement) {
          hunks.push({ before: target, after: replacement });
        }
        if (Array.isArray(args.Edits)) {
          for (const e of args.Edits as Array<{ Target?: string; Replacement?: string }>) {
            hunks.push({ before: e.Target, after: e.Replacement });
          }
        }
      } else if (lowerTool.includes('apply_edits') && Array.isArray(args.edits) && args.edits.length > 0) {
        const first = args.edits[0] as {
          path?: string;
          create?: string;
          hunks?: Array<{ target?: string; replacement?: string; startLine?: number }>;
        };
        if (first.path) {
          filePath = path.isAbsolute(first.path) || !cwd ? first.path : path.resolve(cwd, first.path);
        }
        if (first.create) content = first.create;
        if (Array.isArray(first.hunks)) {
          for (const h of first.hunks) {
            hunks.push({ before: h.target, after: h.replacement, startLine: h.startLine });
          }
        }
      }

      const fileName = filePath ? path.basename(filePath) : toolName;
      const action: 'write' | 'edit' | 'read' =
        lowerTool === 'read_file' ? 'read' : lowerTool === 'write_file' ? 'write' : 'edit';

      const isHtmlFile = /\.(html|htm)$/i.test(filePath);
      const previewTarget: PreviewTarget | undefined =
        isHtmlFile && action !== 'read' && filePath
          ? {
              kind: 'file',
              value: filePath,
              label: fileName,
              updatedAt: ts,
              incremental: action === 'edit',
            }
          : undefined;

      return {
        id,
        ts,
        hookEvent,
        modeHint: previewTarget && isPost ? 'swarm' : 'ide',
        toolName,
        title: `${action === 'write' ? 'Writing' : action === 'edit' ? 'Editing' : 'Reading'} ${fileName}`,
        summary: filePath || fileName,
        status,
        durationMs: raw.durationMs,
        code: {
          filePath: filePath || fileName,
          fileName,
          language: inferLanguage(filePath || fileName),
          action,
          content: content?.slice(0, 12000),
          hunks: hunks.length > 0 ? hunks.slice(0, 8) : undefined,
          startLine: typeof args.StartLine === 'number' ? args.StartLine : 1,
        },
        previewTarget,
        conversationId: raw.conversationId,
        cwd,
      };
    }

    // 3) All other tools -> Telemetry stream
    return {
      id,
      ts,
      hookEvent,
      modeHint: 'telemetry',
      toolName,
      title: isPost ? `Completed ${toolName}` : `Invoking ${toolName}`,
      summary: asString(args.query) || asString(args.toolSummary) || asString(args.Path) || toolName,
      status,
      durationMs: raw.durationMs,
      conversationId: raw.conversationId,
      cwd,
    };
  }

  return null;
}

async function notifyServer(stateDir: string, event: PowerpanelEvent): Promise<void> {
  const infoPath = getServerInfoPath(stateDir);
  if (!fs.existsSync(infoPath)) return;

  let info: ServerDiscoveryInfo;
  try {
    info = JSON.parse(fs.readFileSync(infoPath, 'utf8')) as ServerDiscoveryInfo;
  } catch {
    return;
  }
  if (!info.port) return;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 200);
  try {
    await fetch(`http://127.0.0.1:${info.port}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
      signal: controller.signal,
    });
  } catch {
    // Best-effort push; events.jsonl already persisted the event.
  } finally {
    clearTimeout(timeout);
  }
}

async function main(): Promise<void> {
  try {
    const rawText = await readStdin();
    if (rawText.trim()) {
      const payload = JSON.parse(rawText) as RawHookPayload;
      const event = normalizeHookPayload(payload);
      if (event) {
        const stateDir = resolveStateDir();
        const logPath = getEventsLogPath(stateDir);
        fs.appendFileSync(logPath, `${JSON.stringify(event)}\n`, 'utf8');
        await notifyServer(stateDir, event);
      }
    }
  } catch {
    // Fail open: never block or crash Antigravity's tool execution.
  } finally {
    process.stdout.write('{}');
  }
}

main();
