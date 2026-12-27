import React from 'react';
import {
  DEFAULT_SETTINGS,
  type ColorPalette,
  type FeedbackBehavior,
  type PowerpanelSettings,
  type SwarmSpeed,
  type ThemeMode,
} from '../../shared/types';

interface Props {
  settings: PowerpanelSettings;
  serverPort: number;
  onUpdate: (patch: Partial<PowerpanelSettings>) => void;
}

const PALETTES: Array<{ id: ColorPalette; label: string; desc: string; swatch: string; ring: string }> = [
  { id: 'white', label: '白色', desc: '极简纯白 / 暗夜黑曜', swatch: '#f8fafc', ring: '#94a3b8' },
  { id: 'cream', label: '米白色', desc: '暖纸米白 / 复古琥珀', swatch: '#f5ebd6', ring: '#d4a373' },
  { id: 'blue', label: '蓝色', desc: '冰蓝科技 / 深海电蓝', swatch: '#38bdf8', ring: '#0284c7' },
  { id: 'green', label: '绿色', desc: '薄荷清绿 / 磷光终端', swatch: '#34d399', ring: '#059669' },
  { id: 'pink', label: '粉色', desc: '樱花浅粉 / 赛博玫粉', swatch: '#f472b6', ring: '#db2777' },
];

export const SettingsPage: React.FC<Props> = ({ settings, serverPort, onUpdate }) => {
  return (
    <div className="pp-settings-page">
      <header className="pp-sp-header">
        <div>
          <div className="pp-sp-eyebrow">POWERPANEL // CONTROL CENTER</div>
          <h1 className="pp-sp-title">Powerpanel 设置</h1>
          <p className="pp-sp-subtitle">
            修改会实时保存到本地并自动同步至右侧分屏中的 Powerpanel 实况剧场。
          </p>
        </div>
        <div className="pp-sp-header-actions">
          <span className="pp-sp-status-pill">
            <span className="pp-pulse" />
            {serverPort ? `已连接 127.0.0.1:${serverPort}` : '同步就绪'}
          </span>
          <button
            type="button"
            className="pp-icon-btn"
            onClick={() => onUpdate({ ...DEFAULT_SETTINGS })}
          >
            ↺ 恢复默认
          </button>
        </div>
      </header>

      {/* Live Visual Preview Strip */}
      <section className="pp-sp-preview-card">
        <div className="pp-sp-preview-topbar">
          <span className="pp-brand">
            <span className="pp-pulse" />
            <span>POWERPANEL 实时预览</span>
          </span>
          <span style={{ fontSize: 11, color: 'var(--pp-muted)', fontFamily: 'var(--pp-mono)' }}>
            {settings.theme === 'dark' ? '🌙 夜晚模式' : '☀️ 白天模式'} ·{' '}
            {PALETTES.find((p) => p.id === settings.palette)?.label}
          </span>
        </div>
        <div className="pp-sp-preview-body">
          <div className={`pp-sp-mini-crt ${settings.crtScanlines ? '' : 'no-scanlines'}`}>
            <div>&gt; [TELEMETRY] Theme synced live...</div>
            <div style={{ opacity: 0.78 }}>$ npm run deploy -- --palette={settings.palette}</div>
          </div>
          <div className="pp-sp-mini-ide">
            <div>
              <span style={{ color: 'var(--pp-accent)' }}>const</span> mode = &quot;{settings.swarmDefaultMode}&quot;;
            </div>
            <div style={{ color: 'var(--pp-muted)' }}>// speed: {settings.swarmSpeed} · debounce: {settings.debounceMs}ms</div>
          </div>
        </div>
      </section>

      <div className="pp-sp-grid">
        {/* Card 1: Day/Night & 5 Palettes */}
        <section className="pp-sp-card pp-sp-card-wide">
          <div className="pp-sp-card-title">外观与配色</div>

          <div className="pp-sub-label">昼夜模式</div>
          <div className="pp-seg-group" style={{ maxWidth: 340 }}>
            {(
              [
                ['dark', '🌙 夜晚模式'],
                ['light', '☀️ 白天模式'],
              ] as Array<[ThemeMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`pp-seg-btn ${settings.theme === mode ? 'active' : ''}`}
                onClick={() => onUpdate({ theme: mode })}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="pp-sub-label" style={{ marginTop: 8 }}>
            主题配色（5 色）
          </div>
          <div className="pp-sp-palette-grid">
            {PALETTES.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`pp-sp-palette-card ${settings.palette === p.id ? 'active' : ''}`}
                onClick={() => onUpdate({ palette: p.id })}
              >
                <span
                  className="pp-palette-dot"
                  style={{
                    width: 18,
                    height: 18,
                    background: p.swatch,
                    boxShadow: `0 0 0 2px ${p.ring}`,
                  }}
                />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>{p.label}</div>
                  <div style={{ fontSize: 10, color: 'var(--pp-muted)' }}>{p.desc}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Card 2: Theater Behavior */}
        <section className="pp-sp-card">
          <div className="pp-sp-card-title">剧场行为与氛围</div>

          <label className="pp-toggle-row">
            <span>自动跟随 AI 切换模式（AUTO）</span>
            <input
              type="checkbox"
              checked={settings.autoSwitch}
              onChange={(e) => onUpdate({ autoSwitch: e.target.checked })}
            />
          </label>

          <label className="pp-toggle-row">
            <span>复古程序化微音效</span>
            <input
              type="checkbox"
              checked={settings.sfxEnabled}
              onChange={(e) => onUpdate({ sfxEnabled: e.target.checked })}
            />
          </label>

          <label className="pp-toggle-row">
            <span>终端 CRT 扫描线质感</span>
            <input
              type="checkbox"
              checked={settings.crtScanlines}
              onChange={(e) => onUpdate({ crtScanlines: e.target.checked })}
            />
          </label>

          <div className="pp-sub-label">模式切换防抖节奏</div>
          <div className="pp-seg-group">
            {[
              [0, '实时 (0s)'],
              [1200, '推荐 (1.2s)'],
              [2500, '沉稳 (2.5s)'],
            ].map(([ms, label]) => (
              <button
                key={String(ms)}
                type="button"
                className={`pp-seg-btn ${settings.debounceMs === ms ? 'active' : ''}`}
                onClick={() => onUpdate({ debounceMs: Number(ms) })}
              >
                {label}
              </button>
            ))}
          </div>
        </section>

        {/* Card 3: Swarm Rebuild & Interaction */}
        <section className="pp-sp-card">
          <div className="pp-sp-card-title">Swarm 画布与双向互动</div>

          <div className="pp-sub-label">Swarm 默认重建策略</div>
          <div className="pp-seg-group">
            {(
              [
                ['full', '全页重建'],
                ['incremental', '增量局部'],
              ] as Array<['full' | 'incremental', string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`pp-seg-btn ${settings.swarmDefaultMode === mode ? 'active' : ''}`}
                onClick={() => onUpdate({ swarmDefaultMode: mode })}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="pp-sub-label">Swarm 光标拼装速度</div>
          <div className="pp-seg-group">
            {(
              [
                ['fast', '极速'],
                ['normal', '标准'],
                ['cinematic', '电影感'],
              ] as Array<[SwarmSpeed, string]>
            ).map(([spd, label]) => (
              <button
                key={spd}
                type="button"
                className={`pp-seg-btn ${settings.swarmSpeed === spd ? 'active' : ''}`}
                onClick={() => onUpdate({ swarmSpeed: spd })}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="pp-sub-label">点击代码 / 报错 / 网页元素后的反馈方式</div>
          <div className="pp-seg-group">
            {(
              [
                ['context_and_bubble', '挂载标签 + 快捷气泡'],
                ['context_only', '仅挂载标签'],
              ] as Array<[FeedbackBehavior, string]>
            ).map(([fb, label]) => (
              <button
                key={fb}
                type="button"
                className={`pp-seg-btn ${settings.feedbackBehavior === fb ? 'active' : ''}`}
                onClick={() => onUpdate({ feedbackBehavior: fb })}
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
