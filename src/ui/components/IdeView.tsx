import React, { useEffect, useMemo, useState } from 'react';
import type { PowerpanelState } from '../../shared/types';
import type { FeedbackSelection } from './TelemetryView';
import { sfx } from '../sfx';

interface Props {
  state: PowerpanelState;
  replayNonce: number;
  onSelectFeedback: (sel: FeedbackSelection) => void;
}

interface DisplayLine {
  num: number;
  text: string;
  kind: 'normal' | 'add' | 'del';
}

function highlightTokens(line: string): React.ReactNode {
  const parts = line.split(/(\b(?:import|export|from|const|let|var|function|async|await|return|if|else|for|while|class|interface|type|def|try|catch|new|true|false|null|undefined)\b|"[^"]*"|'[^']*'|`[^`]*`|\/\/.*$)/g);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('//')) return <span key={idx} style={{ color: '#64748b', fontStyle: 'italic' }}>{part}</span>;
    if (part.startsWith('"') || part.startsWith("'") || part.startsWith('`')) {
      return <span key={idx} style={{ color: '#86efac' }}>{part}</span>;
    }
    if (/^(import|export|from|const|let|var|function|async|await|return|if|else|for|while|class|interface|type|def|try|catch|new)$/.test(part)) {
      return <span key={idx} style={{ color: '#c084fc' }}>{part}</span>;
    }
    if (/^(true|false|null|undefined)$/.test(part)) {
      return <span key={idx} style={{ color: '#fbbf24' }}>{part}</span>;
    }
    return <span key={idx}>{part}</span>;
  });
}

const DEMO_CODE = `// Agy Powerpanel — Classic IDE Code Theater
// When Antigravity writes or edits code, lines stream in with Diff highlights.
export async function launchStage(mode: 'telemetry' | 'terminal' | 'ide' | 'swarm') {
  const theater = createPowerpanel({ debounceMs: 1200, sfx: false });
  theater.transitionTo(mode);
  return theater.ready();
}`;

export const IdeView: React.FC<Props> = ({ state, replayNonce, onSelectFeedback }) => {
  const code = state.activeCode;

  const displayLines = useMemo<DisplayLine[]>(() => {
    if (!code) {
      return DEMO_CODE.split('\n').map((text, idx) => ({ num: idx + 1, text, kind: 'normal' }));
    }

    if (code.hunks && code.hunks.length > 0) {
      const out: DisplayLine[] = [];
      let lineNo = code.startLine || 1;
      for (const h of code.hunks) {
        if (h.before) {
          for (const l of h.before.split(/\r?\n/)) {
            out.push({ num: lineNo++, text: `- ${l}`, kind: 'del' });
          }
        }
        if (h.after) {
          for (const l of h.after.split(/\r?\n/)) {
            out.push({ num: lineNo++, text: `+ ${l}`, kind: 'add' });
          }
        }
      }
      return out.slice(0, 200);
    }

    const raw = code.content || `// ${code.action.toUpperCase()} ${code.filePath}`;
    return raw
      .split(/\r?\n/)
      .slice(0, 200)
      .map((text, idx) => ({
        num: (code.startLine || 1) + idx,
        text,
        kind: code.action === 'write' ? 'add' : 'normal',
      }));
  }, [code]);

  const [revealed, setRevealed] = useState(0);

  useEffect(() => {
    setRevealed(0);
    let idx = 0;
    const timer = window.setInterval(() => {
      idx += Math.max(1, Math.ceil(displayLines.length / 26));
      if (idx >= displayLines.length) {
        setRevealed(displayLines.length);
        window.clearInterval(timer);
      } else {
        setRevealed(idx);
        sfx.play('type');
      }
    }, 34);
    return () => window.clearInterval(timer);
  }, [code?.id, displayLines.length, replayNonce]);

  const fileName = code?.fileName || 'powerpanel-demo.ts';
  const filePath = code?.filePath || fileName;
  const language = code?.language || 'typescript';
  const action = code?.action || 'write';

  return (
    <div className="pp-ide">
      <div className="pp-ide-tabs">
        <div className="pp-ide-tab">
          <span>{fileName}</span>
          <span className="pp-ide-badge">{action}</span>
        </div>
        <span style={{ color: '#64748b', fontSize: 10 }}>{language} · 点击任意行可挂载上下文</span>
      </div>

      <div className="pp-ide-body">
        {displayLines.slice(0, revealed).map((row, idx) => {
          const isCursorLine = idx === revealed - 1 && revealed < displayLines.length;
          return (
            <div
              key={`${row.num}-${idx}`}
              className={`pp-code-row ${row.kind === 'add' ? 'diff-add' : row.kind === 'del' ? 'diff-del' : ''} ${isCursorLine ? 'active-line' : ''}`}
              title={`点击挂载 ${fileName}:${row.num} 到输入框`}
              onClick={() => {
                onSelectFeedback({
                  label: `${fileName}:${row.num}`,
                  description: row.text.trim().slice(0, 72),
                  contextText: `[Powerpanel Code Reference]\nFile: ${filePath}\nLine: ${row.num}\nCode: ${row.text}`,
                  quickActionLabel: '⚡ 让 AI 优化这一行',
                  quickPrompt: `请帮我检查并优化 \`${filePath}\` 第 ${row.num} 行：\n\`\`\`${language}\n${row.text}\n\`\`\``,
                });
              }}
            >
              <span className="pp-gutter">{row.num}</span>
              <span className="pp-code-text">
                {highlightTokens(row.text)}
                {isCursorLine && <span className="pp-caret" style={{ background: '#38bdf8' }} />}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
