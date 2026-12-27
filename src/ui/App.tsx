import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import {
  DEFAULT_SETTINGS,
  type PowerpanelMode,
  type PowerpanelSettings,
  type PowerpanelState,
  type PreviewTarget,
} from '../shared/types';
import { TelemetryView, type FeedbackSelection } from './components/TelemetryView';
import { TerminalView } from './components/TerminalView';
import { IdeView } from './components/IdeView';
import { SwarmView } from './components/SwarmView';
import { SettingsPage } from './components/SettingsPage';
import { sfx } from './sfx';

declare global {
  interface Window {
    __POWERPANEL_SURFACE__?: 'stage' | 'settings';
  }
}

const INITIAL_STATE: PowerpanelState = {
  activeMode: 'telemetry',
  lastUpdated: Date.now(),
  isThinking: false,
  thinkingSince: null,
  currentStepTitle: 'Connecting to Powerpanel...',
  activeCommand: null,
  activeCode: null,
  activePreview: {
    kind: 'demo',
    value: 'demo',
    label: 'Swarm Demo Canvas',
    updatedAt: Date.now(),
  },
  recentEvents: [],
  serverPort: 0,
  settings: { ...DEFAULT_SETTINGS },
};

export const App: React.FC = () => {
  const mcpAppRef = useRef<McpApp | null>(null);
  const [state, setState] = useState<PowerpanelState>(INITIAL_STATE);
  const [displayMode, setDisplayMode] = useState<PowerpanelMode>('telemetry');
  const [replayNonce, setReplayNonce] = useState(0);
  const [surface, setSurface] = useState<'stage' | 'settings'>(
    () => (typeof window !== 'undefined' && window.__POWERPANEL_SURFACE__ === 'settings' ? 'settings' : 'stage')
  );
  const [feedback, setFeedback] = useState<FeedbackSelection | null>(null);
  const [canMessage, setCanMessage] = useState(false);
  const [canUpdateContext, setCanUpdateContext] = useState(false);

  const lastModeSwitchAtRef = useRef<number>(0);
  const pendingModeTimerRef = useRef<number | null>(null);

  const settings = state.settings || DEFAULT_SETTINGS;

  useEffect(() => {
    sfx.enabled = settings.sfxEnabled;
  }, [settings.sfxEnabled]);

  const applyIncomingState = useCallback((next: PowerpanelState) => {
    const mergedSettings: PowerpanelSettings = {
      ...DEFAULT_SETTINGS,
      ...(next.settings || {}),
    };
    const normalized: PowerpanelState = { ...next, settings: mergedSettings };
    setState(normalized);

    if (!mergedSettings.autoSwitch) return;

    const targetMode = normalized.activeMode;
    const debounceMs = mergedSettings.debounceMs;

    setDisplayMode((current) => {
      if (current === targetMode) return current;
      const now = Date.now();
      const elapsed = now - lastModeSwitchAtRef.current;

      if (pendingModeTimerRef.current) {
        window.clearTimeout(pendingModeTimerRef.current);
        pendingModeTimerRef.current = null;
      }

      if (targetMode === 'swarm' || debounceMs <= 0 || elapsed >= debounceMs) {
        lastModeSwitchAtRef.current = now;
        sfx.play('switch');
        return targetMode;
      }

      pendingModeTimerRef.current = window.setTimeout(() => {
        lastModeSwitchAtRef.current = Date.now();
        sfx.play('switch');
        setDisplayMode(targetMode);
        pendingModeTimerRef.current = null;
      }, debounceMs - elapsed);

      return current;
    });
  }, []);

  // Connect to Antigravity MCP Apps host
  useEffect(() => {
    const app = new McpApp({ name: 'Powerpanel', version: '0.1.0' }, {});
    mcpAppRef.current = app;

    app.ontoolresult = (result) => {
      const sc = result?.structuredContent as PowerpanelState | undefined;
      if (sc && typeof sc === 'object' && 'activeMode' in sc) {
        applyIncomingState(sc);
      }
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) applyDocumentTheme(ctx.theme);
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    app
      .connect()
      .then(async () => {
        const ctx = app.getHostContext();
        if (ctx?.theme) applyDocumentTheme(ctx.theme);
        if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

        const caps = app.getHostCapabilities();
        setCanMessage(Boolean(caps?.message));
        setCanUpdateContext(Boolean(caps?.updateModelContext));
        // If opened in a global surface (no conversation message/context capabilities), show Settings Center
        if (!window.__POWERPANEL_SURFACE__ && !caps?.message && !caps?.updateModelContext) {
          setSurface('settings');
        }

        try {
          const res = await app.callServerTool({ name: 'powerpanel_get_state', arguments: {} });
          const sc = res?.structuredContent as PowerpanelState | undefined;
          if (sc && 'activeMode' in sc) {
            applyIncomingState(sc);
          }
        } catch {
          // Wait for ontoolresult
        }
      })
      .catch(() => {
        // Standalone dev fallback
      });

    return () => {
      if (pendingModeTimerRef.current) {
        window.clearTimeout(pendingModeTimerRef.current);
      }
    };
  }, [applyIncomingState]);

  // Real-time SSE stream from local bridge + fallback polling
  useEffect(() => {
    if (!state.serverPort) return;
    let es: EventSource | null = null;
    try {
      es = new EventSource(`http://127.0.0.1:${state.serverPort}/events`);
      es.addEventListener('state', (ev) => {
        try {
          const next = JSON.parse((ev as MessageEvent).data) as PowerpanelState;
          applyIncomingState(next);
        } catch {
          // Ignore malformed SSE packet
        }
      });
    } catch {
      // Fallback handled by polling below
    }

    const poll = window.setInterval(async () => {
      const app = mcpAppRef.current;
      if (!app) return;
      try {
        const res = await app.callServerTool({ name: 'powerpanel_get_state', arguments: {} });
        const sc = res?.structuredContent as PowerpanelState | undefined;
        if (sc && sc.lastUpdated > state.lastUpdated) {
          applyIncomingState(sc);
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 3500);

    return () => {
      es?.close();
      window.clearInterval(poll);
    };
  }, [state.serverPort, state.lastUpdated, applyIncomingState]);

  const handleUpdateSettings = useCallback(async (patch: Partial<PowerpanelSettings>) => {
    // Optimistic update for zero-latency theme/color switching
    setState((prev) => ({
      ...prev,
      settings: { ...(prev.settings || DEFAULT_SETTINGS), ...patch },
    }));
    if (typeof patch.sfxEnabled === 'boolean') {
      sfx.enabled = patch.sfxEnabled;
      if (patch.sfxEnabled) sfx.play('snap');
    }
    const app = mcpAppRef.current;
    if (!app) return;
    try {
      const res = await app.callServerTool({
        name: 'powerpanel_update_settings',
        arguments: patch as Record<string, unknown>,
      });
      const sc = res?.structuredContent as PowerpanelState | undefined;
      if (sc && 'activeMode' in sc) {
        setState((prev) => ({
          ...sc,
          settings: { ...DEFAULT_SETTINGS, ...(sc.settings || prev.settings) },
        }));
      }
    } catch {
      // Optimistic state remains active
    }
  }, []);

  const handleManualMode = (mode: PowerpanelMode) => {
    if (pendingModeTimerRef.current) {
      window.clearTimeout(pendingModeTimerRef.current);
      pendingModeTimerRef.current = null;
    }
    lastModeSwitchAtRef.current = Date.now();
    setDisplayMode(mode);
    sfx.play('switch');
  };

  const handleSelectFeedback = useCallback(
    async (sel: FeedbackSelection) => {
      sfx.play('snap');
      if (settings.feedbackBehavior === 'context_and_bubble') {
        setFeedback(sel);
      } else {
        setFeedback(null);
      }
      const app = mcpAppRef.current;
      if (app && canUpdateContext) {
        try {
          await app.updateModelContext({
            content: [
              {
                type: 'text',
                text: sel.contextText,
                _meta: {
                  'com.google.antigravity/ui': {
                    label: sel.label,
                    description: sel.description,
                  },
                },
              } as never,
            ],
          });
        } catch {
          // Non-fatal if host doesn't support context pills on this surface
        }
      }
    },
    [canUpdateContext, settings.feedbackBehavior]
  );

  const handleQuickSend = async () => {
    if (!feedback) return;
    const app = mcpAppRef.current;
    const prompt = feedback.quickPrompt;
    setFeedback(null);
    if (app && canMessage) {
      try {
        await app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: prompt }],
        });
      } catch {
        // Ignore if message capability unavailable
      }
    }
  };

  const handleSetPreview = async (kind: PreviewTarget['kind'], value: string, incremental?: boolean) => {
    const app = mcpAppRef.current;
    if (!app) return;
    try {
      const res = await app.callServerTool({
        name: 'powerpanel_set_preview',
        arguments: { kind, value, incremental: Boolean(incremental) },
      });
      const sc = res?.structuredContent as PowerpanelState | undefined;
      if (sc && 'activeMode' in sc) {
        setState(sc);
        setDisplayMode('swarm');
      }
    } catch {
      // Ignore
    }
  };

  const handleFetchPreviewHtml = useCallback(
    async (target: PreviewTarget): Promise<string | null> => {
      const app = mcpAppRef.current;
      if (app) {
        try {
          const res = await app.callServerTool({
            name: 'powerpanel_get_preview_html',
            arguments: { kind: target.kind, value: target.value },
          });
          const sc = res?.structuredContent as { html?: string } | undefined;
          if (sc?.html) return sc.html;
        } catch {
          // Fall through to direct localhost fetch if available
        }
      }
      if (state.serverPort) {
        const base = `http://127.0.0.1:${state.serverPort}/preview`;
        const url =
          target.kind === 'file'
            ? `${base}?kind=file&path=${encodeURIComponent(target.value)}`
            : target.kind === 'url'
              ? `${base}?kind=url&url=${encodeURIComponent(target.value)}`
              : `${base}?kind=demo`;
        const resp = await fetch(url);
        if (resp.ok) return await resp.text();
      }
      return null;
    },
    [state.serverPort]
  );

  const handleClear = async () => {
    const app = mcpAppRef.current;
    if (!app) return;
    try {
      const res = await app.callServerTool({ name: 'powerpanel_clear_events', arguments: {} });
      const sc = res?.structuredContent as PowerpanelState | undefined;
      if (sc && 'activeMode' in sc) setState(sc);
    } catch {
      // Ignore
    }
  };

  const latestEvent = state.recentEvents[state.recentEvents.length - 1];

  if (surface === 'settings') {
    return (
      <div className="pp-root" data-theme={settings.theme} data-palette={settings.palette}>
        <SettingsPage
          settings={settings}
          serverPort={state.serverPort}
          onUpdate={handleUpdateSettings}
        />
      </div>
    );
  }

  return (
    <div className="pp-root" data-theme={settings.theme} data-palette={settings.palette}>
      <header className="pp-topbar">
        <div className="pp-brand">
          <span className={`pp-pulse ${state.isThinking ? 'thinking' : latestEvent ? '' : 'idle'}`} />
          <span>POWERPANEL</span>
        </div>

        <div className="pp-mode-tabs" role="tablist">
          {(
            [
              ['telemetry', '◉ Telemetry'],
              ['terminal', '>_ CLI'],
              ['ide', '</> IDE'],
              ['swarm', '✦ Swarm'],
            ] as Array<[PowerpanelMode, string]>
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={displayMode === mode}
              className={`pp-mode-btn ${displayMode === mode ? 'active' : ''}`}
              onClick={() => handleManualMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="pp-controls">
          <button
            type="button"
            className={`pp-icon-btn ${settings.autoSwitch ? 'active' : ''}`}
            onClick={() => handleUpdateSettings({ autoSwitch: !settings.autoSwitch })}
            title="自动跟随 AI 状态切换 / 锁定当前视图"
          >
            {settings.autoSwitch ? 'AUTO' : 'LOCK'}
          </button>
          <button
            type="button"
            className="pp-icon-btn"
            onClick={() =>
              handleUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
            title={settings.theme === 'dark' ? '切换到白天模式' : '切换到夜晚模式'}
          >
            {settings.theme === 'dark' ? '🌙' : '☀️'}
          </button>
          <button
            type="button"
            className="pp-icon-btn"
            onClick={() => setReplayNonce((n) => n + 1)}
            title="重播当前视图动画"
          >
            ↺
          </button>
          <button
            type="button"
            className={`pp-icon-btn ${settings.sfxEnabled ? 'active' : ''}`}
            onClick={() => handleUpdateSettings({ sfxEnabled: !settings.sfxEnabled })}
            title={settings.sfxEnabled ? '关闭微音效' : '开启微音效（默认静音）'}
          >
            {settings.sfxEnabled ? '🔊' : '🔇'}
          </button>
          <button
            type="button"
            className="pp-icon-btn"
            onClick={handleClear}
            title="清空遥测记录"
          >
            ⌫
          </button>
        </div>
      </header>

      <main className="pp-stage">
        {displayMode === 'telemetry' && (
          <TelemetryView state={state} onSelectFeedback={handleSelectFeedback} />
        )}
        {displayMode === 'terminal' && (
          <TerminalView
            state={state}
            replayNonce={replayNonce}
            onSelectFeedback={handleSelectFeedback}
          />
        )}
        {displayMode === 'ide' && (
          <IdeView
            state={state}
            replayNonce={replayNonce}
            onSelectFeedback={handleSelectFeedback}
          />
        )}
        {displayMode === 'swarm' && (
          <SwarmView
            state={state}
            replayNonce={replayNonce}
            onSetPreview={handleSetPreview}
            onFetchPreviewHtml={handleFetchPreviewHtml}
            onSelectFeedback={handleSelectFeedback}
          />
        )}

        {feedback && (
          <div className="pp-feedback-bubble">
            <div className="pp-feedback-info">
              <div className="pp-feedback-title">
                📎 {feedback.label} {canUpdateContext ? '· 已挂载到输入框' : ''}
              </div>
              <div className="pp-feedback-sub">{feedback.description}</div>
            </div>
            <div className="pp-feedback-actions">
              {canMessage && (
                <button type="button" className="pp-btn-primary" onClick={handleQuickSend}>
                  {feedback.quickActionLabel}
                </button>
              )}
              <button
                type="button"
                className="pp-icon-btn"
                onClick={() => setFeedback(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>
          </div>
        )}
      </main>

      <footer className="pp-ticker">
        <span className="pp-ticker-msg">
          {latestEvent
            ? `[${latestEvent.hookEvent}] ${latestEvent.title}`
            : 'Hooks armed · waiting for AI activity'}
        </span>
        <span>{state.serverPort ? `127.0.0.1:${state.serverPort}` : 'offline'}</span>
      </footer>
    </div>
  );
};
