import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { resolveStateDir } from '../shared/paths.js';
import { EventBridge } from './event-bridge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://powerpanel/app.html';
const SETTINGS_URI = 'ui://powerpanel/settings.html';
const APP_MIME = 'text/html;profile=mcp-app';

function parseDataDirArg(): string | undefined {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--data-dir=')) {
      return arg.slice('--data-dir='.length);
    }
  }
  return undefined;
}

function readAppHtml(surface: 'stage' | 'settings' = 'stage'): string {
  const overridePath = process.env.POWERPANEL_APP_HTML;
  const htmlPath = overridePath || path.resolve(__dirname, 'app.html');
  if (!fs.existsSync(htmlPath)) {
    return `<!doctype html><html><body style="background:#0b0d12;color:#e2e8f0;font-family:monospace;padding:20px;">Powerpanel UI bundle not found at ${htmlPath}. Run npm run build.</body></html>`;
  }
  const raw = fs.readFileSync(htmlPath, 'utf8');
  const flag = `<script>window.__POWERPANEL_SURFACE__=${JSON.stringify(surface)};</script>`;
  if (/<head[^>]*>/i.test(raw)) {
    return raw.replace(/<head[^>]*>/i, (m) => `${m}\n${flag}`);
  }
  return `${flag}\n${raw}`;
}

async function main(): Promise<void> {
  const stateDir = resolveStateDir(parseDataDirArg());
  const bridge = new EventBridge(stateDir);
  const port = await bridge.start();
  const origin = `http://127.0.0.1:${port}`;

  const server = new McpServer({
    name: 'agy-powerpanel',
    version: '0.1.0',
  });

  // Register MCP App HTML resources:
  // 1) Side pane live 4-mode stage
  server.registerResource(
    'Powerpanel Stage UI',
    APP_URI,
    {
      description: 'Interactive 4-mode live AI theater & Swarm Rebuild side pane for Antigravity.',
      mimeType: APP_MIME,
      _meta: {
        ui: {
          prefersBorder: false,
          csp: {
            connectDomains: [origin],
            frameDomains: [origin],
          },
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME,
          text: readAppHtml('stage'),
          _meta: {
            ui: {
              prefersBorder: false,
              csp: {
                connectDomains: [origin],
                frameDomains: [origin],
              },
            },
          },
        },
      ],
    })
  );

  // 2) Left sidebar global dedicated Settings Center
  server.registerResource(
    'Powerpanel Settings UI',
    SETTINGS_URI,
    {
      description: 'Dedicated full-page settings center for Powerpanel themes, palettes, and theater controls.',
      mimeType: APP_MIME,
      _meta: {
        ui: {
          prefersBorder: false,
          csp: {
            connectDomains: [origin],
          },
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: SETTINGS_URI,
          mimeType: APP_MIME,
          text: readAppHtml('settings'),
          _meta: {
            ui: {
              prefersBorder: false,
              csp: {
                connectDomains: [origin],
              },
            },
          },
        },
      ],
    })
  );

  // Side pane entrypoint: pure 4-mode live theater
  server.registerTool(
    'open_powerpanel',
    {
      title: 'Powerpanel',
      description:
        'Open or update Powerpanel in the side pane to display live AI telemetry, retro CLI, IDE code theater, or Swarm Rebuild web canvas.',
      inputSchema: {
        mode: z.enum(['telemetry', 'terminal', 'ide', 'swarm']).optional(),
        previewUrl: z.string().optional(),
        previewFile: z.string().optional(),
      },
      _meta: {
        ui: {
          resourceUri: APP_URI,
        },
        'com.google.antigravity/ui': {
          entrypoints: [
            {
              type: 'aux_pane',
              title: 'Powerpanel',
              hideFloatingComposer: true,
            },
          ],
        },
      },
    },
    async (args) => {
      if (args.previewUrl) {
        bridge.setPreviewTarget({
          kind: 'url',
          value: args.previewUrl,
          label: args.previewUrl,
          updatedAt: Date.now(),
          incremental: false,
        });
      } else if (args.previewFile) {
        bridge.setPreviewTarget({
          kind: 'file',
          value: args.previewFile,
          label: path.basename(args.previewFile),
          updatedAt: Date.now(),
          incremental: false,
        });
      } else if (args.mode) {
        bridge.setMode(args.mode);
      }

      const state = bridge.getState();
      return {
        content: [
          {
            type: 'text',
            text: `Powerpanel is active in ${state.activeMode} mode (bridge on ${origin}).`,
          },
        ],
        structuredContent: state as unknown as Record<string, unknown>,
      };
    }
  );

  // Left sidebar global entrypoint: dedicated Powerpanel Settings Center
  server.registerTool(
    'open_powerpanel_settings',
    {
      title: 'Powerpanel',
      description: 'Open the dedicated Powerpanel Settings Center (day/night mode, 5 color palettes, and theater behavior).',
      inputSchema: {},
      _meta: {
        ui: {
          resourceUri: SETTINGS_URI,
        },
        'com.google.antigravity/ui': {
          entrypoints: [
            {
              type: 'global',
              title: 'Powerpanel',
            },
          ],
        },
      },
    },
    async () => {
      const state = bridge.getState();
      return {
        content: [{ type: 'text', text: 'Powerpanel Settings Center opened.' }],
        structuredContent: state as unknown as Record<string, unknown>,
      };
    }
  );

  // App-only tools (hidden from model)
  server.registerTool(
    'powerpanel_get_state',
    {
      title: 'Get Powerpanel State',
      description: 'Fetch latest Powerpanel live state and event stream.',
      inputSchema: {},
      _meta: { ui: { visibility: ['app'] } },
    },
    async () => {
      const state = bridge.getState();
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: state as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    'powerpanel_set_preview',
    {
      title: 'Set Preview Target',
      description: 'Set Swarm Rebuild preview target to a local URL, file path, or demo.',
      inputSchema: {
        kind: z.enum(['demo', 'file', 'url']),
        value: z.string(),
        incremental: z.boolean().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (args) => {
      const state = bridge.setPreviewTarget({
        kind: args.kind,
        value: args.value,
        label: args.kind === 'file' ? path.basename(args.value) : args.value,
        updatedAt: Date.now(),
        incremental: Boolean(args.incremental),
      });
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: state as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    'powerpanel_get_preview_html',
    {
      title: 'Get Preview HTML',
      description: 'Return Swarm-injected HTML for the active or requested preview target.',
      inputSchema: {
        kind: z.enum(['demo', 'file', 'url']).optional(),
        value: z.string().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (args) => {
      const current = bridge.getState().activePreview;
      const target =
        args.kind && args.value
          ? {
              kind: args.kind,
              value: args.value,
              label: args.kind === 'file' ? path.basename(args.value) : args.value,
              updatedAt: Date.now(),
              incremental: false,
            }
          : current;
      const html = await bridge.renderPreviewHtml(target);
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { html, target } as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    'powerpanel_update_settings',
    {
      title: 'Update Powerpanel Settings',
      description: 'Persist theme, color palette, and theater behavior settings.',
      inputSchema: {
        theme: z.enum(['dark', 'light']).optional(),
        palette: z.enum(['white', 'cream', 'blue', 'green', 'pink']).optional(),
        autoSwitch: z.boolean().optional(),
        debounceMs: z.number().min(0).max(5000).optional(),
        sfxEnabled: z.boolean().optional(),
        crtScanlines: z.boolean().optional(),
        swarmDefaultMode: z.enum(['full', 'incremental']).optional(),
        swarmSpeed: z.enum(['fast', 'normal', 'cinematic']).optional(),
        feedbackBehavior: z.enum(['context_and_bubble', 'context_only']).optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (args) => {
      const state = bridge.updateSettings(args);
      return {
        content: [{ type: 'text', text: 'updated' }],
        structuredContent: state as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    'powerpanel_clear_events',
    {
      title: 'Clear Events',
      description: 'Clear recent telemetry events in Powerpanel.',
      inputSchema: {},
      _meta: { ui: { visibility: ['app'] } },
    },
    async () => {
      const state = bridge.clearEvents();
      return {
        content: [{ type: 'text', text: 'cleared' }],
        structuredContent: state as unknown as Record<string, unknown>,
      };
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(`[agy-powerpanel] fatal: ${String(err)}\n`);
  process.exit(1);
});
