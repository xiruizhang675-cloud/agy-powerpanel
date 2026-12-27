import React, { useEffect, useMemo, useState } from 'react';
import type { PowerpanelState } from '../../shared/types';
import type { FeedbackSelection } from './TelemetryView';
import { sfx } from '../sfx';

interface Props {
  state: PowerpanelState;
  replayNonce: number;
  onSelectFeedback: (sel: FeedbackSelection) => void;
}

const ERROR_LINE_RE = /\b(error|err!|failed|fail|exception|traceback|syntaxerror|typeerror|cannot find|enoent|fatal)\b/i;

export const TerminalView: React.FC<Props> = ({ state, replayNonce, onSelectFeedback }) => {
  const cmd = state.activeCommand;
  const commandText = cmd?.commandLine || 'npm run test -- --reporter=verbose';
  const outputText =
    cmd?.output ??
    (cmd
      ? 'Executing command in workspace...\nStreaming output when step completes...'
      : 'Agy Powerpanel Retro CLI ready.\nWhen Antigravity runs a shell command, it will stream here in phosphor green.\nTip: Click any error line to attach it to your chat composer.');

  const [typedLen, setTypedLen] = useState(0);
  const [visibleLines, setVisibleLines] = useState(0);

  const lines = useMemo(() => outputText.split(/\r?\n/).slice(0, 180), [outputText]);

  useEffect(() => {
    setTypedLen(0);
    setVisibleLines(0);
    let idx = 0;
    const cmdTimer = window.setInterval(() => {
      idx += Math.max(1, Math.ceil(commandText.length / 22));
      if (idx >= commandText.length) {
        setTypedLen(commandText.length);
        window.clearInterval(cmdTimer);
      } else {
        setTypedLen(idx);
        sfx.play('type');
      }
    }, 24);

    let lineIdx = 0;
    const outTimer = window.setInterval(() => {
      lineIdx += Math.max(1, Math.ceil(lines.length / 24));
      if (lineIdx >= lines.length) {
        setVisibleLines(lines.length);
        window.clearInterval(outTimer);
      } else {
        setVisibleLines(lineIdx);
      }
    }, 32);

    return () => {
      window.clearInterval(cmdTimer);
      window.clearInterval(outTimer);
    };
  }, [cmd?.id, commandText, lines.length, replayNonce]);

  const statusBadge =
    cmd?.status === 'running'
      ? 'RUNNING'
      : cmd?.status === 'error'
        ? `EXIT ${cmd.exitCode ?? 1}`
        : cmd
          ? 'EXIT 0'
          : 'READY';

  return (
    <div className={`pp-crt ${state.settings.crtScanlines ? '' : 'no-scanlines'}`}>
      <div className="pp-crt-header">
        <span>RETRO CLI // {cmd?.cwd ? cmd.cwd.split(/[\\/]/).slice(-2).join('/') : 'WORKSPACE'}</span>
        <span style={{ color: cmd?.status === 'error' ? '#fda4af' : '#34d399' }}>{statusBadge}</span>
      </div>

      <div className="pp-crt-body">
        <div style={{ marginBottom: 10, color: '#a7f3d0', fontWeight: 700 }}>
          <span style={{ color: '#38bdf8' }}>agy@powerpanel</span>
          <span style={{ color: '#64748b' }}>:</span>
          <span style={{ color: '#fbbf24' }}>~</span>
          <span style={{ color: '#64748b' }}>$ </span>
          <span>{commandText.slice(0, typedLen)}</span>
          {(typedLen < commandText.length || cmd?.status === 'running') && <span className="pp-caret" />}
        </div>

        <div>
          {lines.slice(0, visibleLines).map((line, i) => {
            const isErr = ERROR_LINE_RE.test(line);
            return (
              <div
                key={`${i}-${line.slice(0, 16)}`}
                className={`pp-cli-line ${isErr ? 'is-error' : ''}`}
                title="点击挂载该行到对话输入框"
                onClick={() => {
                  onSelectFeedback({
                    label: isErr ? `Terminal Error (L${i + 1})` : `Terminal Output (L${i + 1})`,
                    description: line.trim().slice(0, 80) || '(empty line)',
                    contextText: `[Powerpanel Terminal Line ${i + 1}]\nCommand: ${commandText}\nLine: ${line}`,
                    quickActionLabel: isErr ? '⚡ 让 AI 修复此报错' : '⚡ 让 AI 解释此输出',
                    quickPrompt: isErr
                      ? `请帮我修复命令 \`${commandText}\` 中的这行报错：\n\`\`\`\n${line}\n\`\`\``
                      : `请解释一下命令 \`${commandText}\` 的这行输出：\n\`\`\`\n${line}\n\`\`\``,
                  });
                }}
              >
                {line || ' '}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
