import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { URL } from 'node:url';
import {
  DEFAULT_SETTINGS,
  type PowerpanelEvent,
  type PowerpanelMode,
  type PowerpanelSettings,
  type PowerpanelState,
  type PreviewTarget,
} from '../shared/types.js';
import { getEventsLogPath, getServerInfoPath, getSettingsPath } from '../shared/paths.js';
import { DEMO_PAGE_HTML, SWARM_INJECT_SCRIPT } from './swarm-engine.js';

const MAX_RECENT_EVENTS = 80;

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
};

function injectSwarmScript(html: string, baseHref?: string): string {
  let out = html;
  if (baseHref && !/<base\s/i.test(out)) {
    const baseTag = `<base href="${baseHref}">`;
    if (/<head[^>]*>/i.test(out)) {
      out = out.replace(/<head[^>]*>/i, (m) => `${m}\n${baseTag}`);
    } else {
      out = `${baseTag}\n${out}`;
    }
  }
  if (/<\/body>/i.test(out)) {
    return out.replace(/<\/body>/i, `${SWARM_INJECT_SCRIPT}\n</body>`);
  }
  return `${out}\n${SWARM_INJECT_SCRIPT}`;
}

function isAllowedLocalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

export class EventBridge {
  private readonly stateDir: string;
  private server: http.Server | null = null;
  private sseClients = new Set<http.ServerResponse>();
  private state: PowerpanelState;

  constructor(stateDir: string) {
    this.stateDir = stateDir;
    this.state = {
      activeMode: 'telemetry',
      lastUpdated: Date.now(),
      isThinking: false,
      thinkingSince: null,
      currentStepTitle: 'Agy Powerpanel ready',
      activeCommand: null,
      activeCode: null,
      activePreview: {
        kind: 'demo',
        value: 'demo',
        label: 'Swarm Demo Canvas',
        updatedAt: Date.now(),
        incremental: false,
      },
      recentEvents: [],
      serverPort: 0,
      settings: this.loadSettings(),
    };
    this.hydrateFromLog();
  }

  private loadSettings(): PowerpanelSettings {
    const settingsPath = getSettingsPath(this.stateDir);
    if (!fs.existsSync(settingsPath)) return { ...DEFAULT_SETTINGS };
    try {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as Partial<PowerpanelSettings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  public updateSettings(patch: Partial<PowerpanelSettings>): PowerpanelState {
    const merged: PowerpanelSettings = { ...this.state.settings, ...patch };
    this.state = {
      ...this.state,
      settings: merged,
      lastUpdated: Date.now(),
    };
    try {
      fs.writeFileSync(getSettingsPath(this.stateDir), JSON.stringify(merged, null, 2), 'utf8');
    } catch {
      // Ignore write error
    }
    this.broadcastState();
    return this.state;
  }

  private hydrateFromLog(): void {
    const logPath = getEventsLogPath(this.stateDir);
    if (!fs.existsSync(logPath)) return;
    try {
      const lines = fs
        .readFileSync(logPath, 'utf8')
        .split('\n')
        .filter((l) => l.trim().length > 0)
        .slice(-MAX_RECENT_EVENTS);
      for (const line of lines) {
        try {
          const ev = JSON.parse(line) as PowerpanelEvent;
          this.applyEvent(ev, false);
        } catch {
          // Ignore malformed line
        }
      }
    } catch {
      // Ignore read errors
    }
  }

  public getState(): PowerpanelState {
    return this.state;
  }

  public setPreviewTarget(target: PreviewTarget): PowerpanelState {
    this.state = {
      ...this.state,
      activeMode: 'swarm',
      activePreview: target,
      lastUpdated: Date.now(),
    };
    this.broadcastState();
    return this.state;
  }

  public setMode(mode: PowerpanelMode): PowerpanelState {
    this.state = {
      ...this.state,
      activeMode: mode,
      lastUpdated: Date.now(),
    };
    this.broadcastState();
    return this.state;
  }

  public clearEvents(): PowerpanelState {
    this.state = {
      ...this.state,
      recentEvents: [],
      activeCommand: null,
      activeCode: null,
      isThinking: false,
      thinkingSince: null,
      currentStepTitle: 'Stage cleared — waiting for AI activity',
      lastUpdated: Date.now(),
    };
    try {
      fs.writeFileSync(getEventsLogPath(this.stateDir), '', 'utf8');
    } catch {
      // Ignore
    }
    this.broadcastState();
    return this.state;
  }

  public applyEvent(ev: PowerpanelEvent, broadcast = true): void {
    const recentEvents = [...this.state.recentEvents, ev].slice(-MAX_RECENT_EVENTS);
    let isThinking = this.state.isThinking;
    let thinkingSince = this.state.thinkingSince;

    if (ev.hookEvent === 'PreInvocation') {
      isThinking = true;
      thinkingSince = ev.ts;
    } else if (ev.hookEvent === 'Stop' || ev.hookEvent === 'SessionStart') {
      isThinking = false;
      thinkingSince = null;
    }

    const activeCommand = ev.command
      ? {
          ...ev.command,
          id: ev.id,
          status: ev.status,
          ts: ev.ts,
          output: ev.command.output ?? (this.state.activeCommand?.commandLine === ev.command.commandLine ? this.state.activeCommand.output : undefined),
        }
      : this.state.activeCommand;

    const activeCode = ev.code
      ? {
          ...ev.code,
          id: ev.id,
          status: ev.status,
          ts: ev.ts,
        }
      : this.state.activeCode;

    const activePreview = ev.previewTarget ?? this.state.activePreview;

    // Keep the stage sticky on PostInvocation / Stop so completed CLI, IDE, or Swarm
    // scenes are never immediately overwritten back to telemetry.
    let nextMode: PowerpanelMode = this.state.activeMode;
    if (ev.hookEvent === 'PostInvocation' || ev.hookEvent === 'Stop' || ev.hookEvent === 'SessionStart') {
      nextMode = this.state.activeMode;
    } else if (ev.hookEvent === 'PreInvocation') {
      const recentlyRebuiltSwarm =
        this.state.activeMode === 'swarm' &&
        ev.ts - this.state.activePreview.updatedAt < 8000;
      nextMode = recentlyRebuiltSwarm ? 'swarm' : 'telemetry';
    } else {
      nextMode = ev.modeHint;
    }

    this.state = {
      ...this.state,
      activeMode: nextMode,
      lastUpdated: ev.ts,
      isThinking,
      thinkingSince,
      currentStepTitle: ev.title,
      activeCommand,
      activeCode,
      activePreview,
      recentEvents,
      workspacePath: ev.cwd || this.state.workspacePath,
    };

    if (broadcast) {
      this.broadcastState();
    }
  }

  private broadcastState(): void {
    const payload = `event: state\ndata: ${JSON.stringify(this.state)}\n\n`;
    for (const res of this.sseClients) {
      try {
        res.write(payload);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  public async start(): Promise<number> {
    if (this.server) return this.state.serverPort;

    const server = http.createServer(async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const urlObj = new URL(req.url || '/', `http://127.0.0.1:${this.state.serverPort || 80}`);

      if (req.method === 'GET' && urlObj.pathname === '/state') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(this.state));
        return;
      }

      if (req.method === 'GET' && urlObj.pathname === '/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(`event: state\ndata: ${JSON.stringify(this.state)}\n\n`);
        this.sseClients.add(res);
        req.on('close', () => this.sseClients.delete(res));
        return;
      }

      if (req.method === 'POST' && urlObj.pathname === '/ingest') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 512_000) req.destroy();
        });
        req.on('end', () => {
          try {
            const ev = JSON.parse(body) as PowerpanelEvent;
            this.applyEvent(ev, true);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{"ok":true}');
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end('{"ok":false}');
          }
        });
        return;
      }

      if (req.method === 'GET' && urlObj.pathname === '/preview') {
        await this.handlePreview(urlObj, res);
        return;
      }

      if (req.method === 'GET' && urlObj.pathname === '/preview-asset') {
        this.handlePreviewAsset(urlObj, res);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    this.server = server;
    this.state = { ...this.state, serverPort: port };

    fs.writeFileSync(
      getServerInfoPath(this.stateDir),
      JSON.stringify({ port, pid: process.pid, updatedAt: Date.now() }, null, 2),
      'utf8'
    );

    return port;
  }

  public async renderPreviewHtml(target: PreviewTarget): Promise<string> {
    if (target.kind === 'demo') {
      return injectSwarmScript(DEMO_PAGE_HTML);
    }

    if (target.kind === 'file') {
      const filePath = target.value;
      if (!filePath || !fs.existsSync(filePath)) {
        return `<html><body style="font-family:sans-serif;padding:24px;color:#cbd5e1;background:#0f172a">File not found: ${filePath}</body></html>`;
      }
      const html = fs.readFileSync(filePath, 'utf8');
      const dir = path.dirname(filePath);
      const port = this.state.serverPort;
      const baseHref = port
        ? `http://127.0.0.1:${port}/preview-asset?root=${encodeURIComponent(dir)}&rel=`
        : '';
      const rewritten = baseHref
        ? html.replace(
            /(src|href)=["'](?!https?:|data:|#|\/|mailto:)([^"']+)["']/gi,
            (_m, attr, relPath) => `${attr}="${baseHref}${encodeURIComponent(relPath)}"`
          )
        : html;
      return injectSwarmScript(rewritten);
    }

    if (target.kind === 'url') {
      const targetUrl = target.value;
      if (!isAllowedLocalUrl(targetUrl)) {
        return `<html><body style="font-family:sans-serif;padding:24px;color:#fca5a5;background:#0f172a">Only http(s)://localhost or 127.0.0.1 URLs are supported by the local Swarm proxy.</body></html>`;
      }
      try {
        const upstream = await fetch(targetUrl);
        const text = await upstream.text();
        const parsed = new URL(targetUrl);
        const baseOrigin = `${parsed.protocol}//${parsed.host}/`;
        return injectSwarmScript(text, baseOrigin);
      } catch (err) {
        return `<html><body style="font-family:monospace;padding:24px;color:#fca5a5;background:#0f172a"><h3>Preview unreachable</h3><p>${targetUrl}</p><pre>${String(err)}</pre></body></html>`;
      }
    }

    return injectSwarmScript(DEMO_PAGE_HTML);
  }

  private async handlePreview(urlObj: URL, res: http.ServerResponse): Promise<void> {
    const kind = urlObj.searchParams.get('kind') || 'demo';

    if (kind === 'demo') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(injectSwarmScript(DEMO_PAGE_HTML));
      return;
    }

    if (kind === 'file') {
      const filePath = urlObj.searchParams.get('path') || '';
      if (!filePath || !fs.existsSync(filePath)) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<html><body style="font-family:sans-serif;padding:24px;color:#cbd5e1;background:#0f172a">File not found: ${filePath}</body></html>`);
        return;
      }
      const html = fs.readFileSync(filePath, 'utf8');
      const dir = path.dirname(filePath);
      const baseHref = `/preview-asset?root=${encodeURIComponent(dir)}&rel=`;
      // Rewrite relative src/href for local assets cleanly when needed
      const rewritten = html.replace(
        /(src|href)=["'](?!https?:|data:|#|\/|mailto:)([^"']+)["']/gi,
        (_m, attr, relPath) => `${attr}="${baseHref}${encodeURIComponent(relPath)}"`
      );
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(injectSwarmScript(rewritten));
      return;
    }

    if (kind === 'url') {
      const targetUrl = urlObj.searchParams.get('url') || '';
      if (!isAllowedLocalUrl(targetUrl)) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<html><body style="font-family:sans-serif;padding:24px;color:#fca5a5;background:#0f172a">Only http(s)://localhost or 127.0.0.1 URLs are supported by the local Swarm proxy.</body></html>`);
        return;
      }
      try {
        const upstream = await fetch(targetUrl);
        const contentType = upstream.headers.get('content-type') || 'text/html; charset=utf-8';
        const text = await upstream.text();
        if (contentType.includes('text/html')) {
          const parsed = new URL(targetUrl);
          const baseOrigin = `${parsed.protocol}//${parsed.host}/`;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(injectSwarmScript(text, baseOrigin));
        } else {
          res.writeHead(upstream.status, { 'Content-Type': contentType });
          res.end(text);
        }
      } catch (err) {
        res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<html><body style="font-family:monospace;padding:24px;color:#fca5a5;background:#0f172a"><h3>Preview unreachable</h3><p>${targetUrl}</p><pre>${String(err)}</pre></body></html>`
        );
      }
      return;
    }

    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Unsupported preview kind');
  }

  private handlePreviewAsset(urlObj: URL, res: http.ServerResponse): void {
    const root = urlObj.searchParams.get('root') || '';
    const rel = urlObj.searchParams.get('rel') || '';
    if (!root || !rel) {
      res.writeHead(400);
      res.end();
      return;
    }
    const resolvedRoot = path.resolve(root);
    const resolvedFile = path.resolve(resolvedRoot, rel);
    if (!resolvedFile.startsWith(resolvedRoot) || !fs.existsSync(resolvedFile)) {
      res.writeHead(404);
      res.end();
      return;
    }
    const ext = path.extname(resolvedFile).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_MAP[ext] || 'application/octet-stream' });
    fs.createReadStream(resolvedFile).pipe(res);
  }
}
