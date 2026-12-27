import React, { useEffect, useState } from 'react';
import type { PowerpanelEvent, PowerpanelState } from '../../shared/types';

export interface FeedbackSelection {
  label: string;
  description: string;
  contextText: string;
  quickActionLabel: string;
  quickPrompt: string;
}

interface Props {
  state: PowerpanelState;
  onSelectFeedback: (sel: FeedbackSelection) => void;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toTimeString().slice(0, 8);
}

export const TelemetryView: React.FC<Props> = ({ state, onSelectFeedback }) => {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!state.isThinking || !state.thinkingSince) {
      setElapsedSec(0);
      return;
    }
    const tick = () => {
      setElapsedSec(Math.max(0, (Date.now() - (state.thinkingSince || Date.now())) / 1000));
    };
    tick();
    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, [state.isThinking, state.thinkingSince]);

  // Asymptotic realistic progress: climbs smoothly toward 94% while thinking, 100% when idle
  const pct = state.isThinking
    ? Math.min(94, Math.round(18 + 76 * (1 - Math.exp(-elapsedSec / 7.5))))
    : state.recentEvents.length > 0
      ? 100
      : 0;

  const phaseText = state.isThinking
    ? elapsedSec < 2
      ? 'PARSING CONTEXT & WORKSPACE SIGNALS'
      : elapsedSec < 6
        ? 'REASONING & PLANNING EXECUTION GRAPH'
        : 'SYNTHESIZING RESPONSE & VERIFYING STEPS'
    : 'STANDBY — LISTENING FOR ANTIGRAVITY HOOKS';

  const events: PowerpanelEvent[] = state.recentEvents.slice(-30);

  return (
    <div className={`pp-crt ${state.settings.crtScanlines ? '' : 'no-scanlines'}`}>
      <div className="pp-crt-header">
        <span>TELEMETRY // LIVE KERNEL LOG</span>
        <span>
          {state.isThinking ? `ELAPSED ${elapsedSec.toFixed(1)}s` : 'IDLE'} · {pct}%
        </span>
      </div>

      <div className="pp-crt-body">
        <div className="pp-progress-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span style={{ color: '#a7f3d0', fontWeight: 700 }}>{phaseText}</span>
            <span style={{ color: '#38bdf8' }}>{pct}%</span>
          </div>
          <div style={{ fontSize: 11, color: '#6ee7b7', marginTop: 4 }}>
            &gt; {state.currentStepTitle}
            {state.isThinking && <span className="pp-caret" />}
          </div>
          <div className="pp-progress-bar-track">
            <div className="pp-progress-bar-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {events.length === 0 ? (
          <div style={{ color: '#4d7c6f', padding: '12px 4px' }}>
            <div>[BOOT] Agy Powerpanel telemetry stream connected.</div>
            <div>[WAIT] Send any prompt to Antigravity to watch live thinking, CLI, IDE, and Swarm Rebuild modes auto-activate.</div>
          </div>
        ) : (
          events.map((ev) => {
            const isErr = ev.status === 'error';
            return (
              <div
                key={ev.id}
                className={`pp-log-line ${isErr ? 'error' : ''}`}
                title={isErr ? 'Click to attach this error to chat' : undefined}
                onClick={() => {
                  if (!isErr) return;
                  onSelectFeedback({
                    label: `Error: ${ev.title.slice(0, 32)}`,
                    description: ev.summary || ev.title,
                    contextText: `[Powerpanel Telemetry Error]\nTool: ${ev.toolName || ev.hookEvent}\nTitle: ${ev.title}\nDetail: ${ev.summary || ''}`,
                    quickActionLabel: '⚡ 让 AI 排查此异常',
                    quickPrompt: `请帮我排查并修复刚刚在 ${ev.toolName || '执行过程'} 中出现的异常：${ev.title}`,
                  });
                }}
              >
                <span className="pp-log-time">[{formatTime(ev.ts)}]</span>
                <span className="pp-log-tag">[{ev.hookEvent}]</span>
                <span>
                  {ev.title}
                  {ev.summary && ev.summary !== ev.title ? ` — ${ev.summary.slice(0, 120)}` : ''}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
