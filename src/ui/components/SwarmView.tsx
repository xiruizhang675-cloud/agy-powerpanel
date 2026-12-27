import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PowerpanelState, PreviewTarget } from '../../shared/types';
import type { FeedbackSelection } from './TelemetryView';
import { sfx } from '../sfx';

interface Props {
  state: PowerpanelState;
  replayNonce: number;
  onSetPreview: (kind: PreviewTarget['kind'], value: string, incremental?: boolean) => void;
  onFetchPreviewHtml: (target: PreviewTarget) => Promise<string | null>;
  onSelectFeedback: (sel: FeedbackSelection) => void;
}

const AGENTS = [
  { name: 'Layout', color: '#38bdf8' },
  { name: 'Style', color: '#a78bfa' },
  { name: 'Copy', color: '#34d399' },
  { name: 'Motion', color: '#fbbf24' },
  { name: 'Polish', color: '#fb7185' },
];

interface SwarmTarget {
  el: HTMLElement;
  isText: boolean;
  propBadge: string;
  fingerprint: string;
}

function getCssSelector(el: Element): string {
  if (el.id) return `#${el.id}`;
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && parts.length < 4 && !cur.classList.contains('pp-shadow-body')) {
    let part = cur.tagName.toLowerCase();
    if (cur.classList && cur.classList.length > 0) {
      const cls = Array.from(cur.classList).slice(0, 2).join('.');
      if (cls) part += `.${cls}`;
    }
    parts.unshift(part);
    cur = cur.parentElement;
  }
  return parts.join(' > ') || el.tagName.toLowerCase();
}

function buildPropBadge(el: HTMLElement): string {
  const style = window.getComputedStyle(el);
  const tag = el.tagName.toLowerCase();
  if (['h1', 'h2', 'h3', 'h4', 'p'].includes(tag)) {
    return `${style.fontWeight} · ${style.fontSize}`;
  }
  if (style.borderRadius && style.borderRadius !== '0px') {
    return `${style.display} · r:${style.borderRadius.split(' ')[0]}`;
  }
  return `${style.display} · ${Math.round(el.getBoundingClientRect().width)}px`;
}

function collectShadowTargets(root: ShadowRoot, containerRect: DOMRect): SwarmTarget[] {
  const selectors = [
    'header',
    'nav',
    'h1',
    'h2',
    'h3',
    'h4',
    'p',
    'button',
    'a',
    'img',
    'svg',
    'input',
    'article',
    'section',
    '[class*="card"]',
    '[class*="badge"]',
    '[class*="pill"]',
    '[class*="hero"]',
    'footer',
  ];
  const seen = new Set<Element>();
  const list: Array<SwarmTarget & { top: number; left: number }> = [];

  for (const sel of selectors) {
    let nodes: NodeListOf<Element>;
    try {
      nodes = root.querySelectorAll(sel);
    } catch {
      continue;
    }
    for (const node of nodes) {
      if (!(node instanceof HTMLElement)) continue;
      if (seen.has(node) || node.classList.contains('pp-shadow-body')) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 10) continue;
      const relTop = rect.top - containerRect.top;
      if (relTop > containerRect.height * 1.8 || relTop < -60) continue;
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      seen.add(node);
      const tag = node.tagName.toLowerCase();
      list.push({
        el: node,
        top: rect.top,
        left: rect.left,
        isText:
          ['h1', 'h2', 'h3', 'h4', 'p', 'button', 'a', 'footer'].includes(tag) &&
          node.children.length === 0 &&
          (node.textContent || '').trim().length > 0,
        propBadge: buildPropBadge(node),
        fingerprint: `${getCssSelector(node)}::${(node.textContent || '').trim().slice(0, 32)}`,
      });
    }
  }

  list.sort((a, b) => a.top - b.top || a.left - b.left);
  return list.slice(0, 32);
}

function createCursorEl(agent: { name: string; color: string }): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.style.cssText =
    'position:absolute;left:0;top:0;z-index:20;pointer-events:none;transition:transform 260ms cubic-bezier(0.22,1,0.36,1);will-change:transform;';
  wrap.innerHTML =
    `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4))">` +
    `<path d="M4 3L20 11L12.5 13.5L9.5 21L4 3Z" fill="${agent.color}" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>` +
    `</svg>` +
    `<div style="position:absolute;left:14px;top:14px;background:${agent.color};color:#090d16;font:700 10px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;padding:2px 6px;border-radius:999px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.3);">` +
    `${agent.name}</div>`;
  return wrap;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export const SwarmView: React.FC<Props> = ({
  state,
  replayNonce,
  onSetPreview,
  onFetchPreviewHtml,
  onSelectFeedback,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<ShadowRoot | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const cancelTokenRef = useRef(0);
  const prevFingerprintsRef = useRef<string[]>([]);

  const [inputVal, setInputVal] = useState(
    state.activePreview.kind === 'demo' ? '' : state.activePreview.value
  );
  const [inspectMode, setInspectMode] = useState(false);
  const [swarmStatus, setSwarmStatus] = useState<'idle' | 'rebuilding'>('idle');
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [loadError, setLoadError] = useState<string>('');
  const [hoverRect, setHoverRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    label: string;
  } | null>(null);

  useEffect(() => {
    if (state.activePreview.kind !== 'demo') {
      setInputVal(state.activePreview.value);
    }
  }, [state.activePreview.kind, state.activePreview.value]);

  const runSwarmRebuild = useCallback(async (mode: 'full' | 'incremental') => {
    const shadow = shadowRef.current;
    const overlay = overlayRef.current;
    const wrap = canvasWrapRef.current;
    if (!shadow || !overlay || !wrap) return;

    const myToken = ++cancelTokenRef.current;
    overlay.innerHTML = '';

    const wrapRect = wrap.getBoundingClientRect();
    const allTargets = collectShadowTargets(shadow, wrapRect);
    if (allTargets.length === 0) return;

    const prevSet = new Set(prevFingerprintsRef.current);
    let targets = allTargets;
    if (mode === 'incremental' && prevSet.size > 0) {
      const changed = allTargets.filter((t) => !prevSet.has(t.fingerprint));
      if (changed.length > 0) targets = changed;
    }
    prevFingerprintsRef.current = allTargets.map((t) => t.fingerprint);

    setSwarmStatus('rebuilding');

    const saved = targets.map((t) => {
      const origOpacity = t.el.style.opacity;
      const origTransform = t.el.style.transform;
      const origTransition = t.el.style.transition;
      const origText = t.isText ? t.el.textContent : null;
      t.el.style.transition = 'none';
      t.el.style.opacity = '0';
      t.el.style.transform = 'scale(0.95)';
      return { origOpacity, origTransform, origTransition, origText };
    });

    const cursorCount = Math.min(AGENTS.length, Math.max(2, Math.ceil(targets.length / 4)));
    const cursors = AGENTS.slice(0, cursorCount).map((agent, idx) => {
      const el = createCursorEl(agent);
      const startX = (wrapRect.width / (cursorCount + 1)) * (idx + 1);
      el.style.transform = `translate(${Math.round(startX)}px, 16px)`;
      overlay.appendChild(el);
      return { agent, el };
    });

    const buckets: Array<Array<{ target: SwarmTarget; save: (typeof saved)[number] }>> = Array.from(
      { length: cursorCount },
      () => []
    );
    targets.forEach((t, i) => buckets[i % cursorCount].push({ target: t, save: saved[i] }));

    const speedMult =
      state.settings.swarmSpeed === 'fast'
        ? 0.5
        : state.settings.swarmSpeed === 'cinematic'
          ? 1.7
          : 1;

    await Promise.all(
      buckets.map(async (bucket, cIdx) => {
        const { agent, el: cursorEl } = cursors[cIdx];
        await sleep(Math.round(cIdx * 80 * speedMult));
        for (const { target, save } of bucket) {
          if (cancelTokenRef.current !== myToken) return;
          const curWrapRect = wrap.getBoundingClientRect();
          const r = target.el.getBoundingClientRect();
          const left = r.left - curWrapRect.left + wrap.scrollLeft;
          const top = r.top - curWrapRect.top + wrap.scrollTop;

          cursorEl.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;

          const box = document.createElement('div');
          box.style.cssText =
            `position:absolute;left:${left}px;top:${top}px;width:${r.width}px;height:${r.height}px;` +
            `border:1.5px dashed ${agent.color};border-radius:5px;background:${agent.color}18;box-sizing:border-box;transition:opacity 240ms ease;pointer-events:none;`;

          const dim = document.createElement('div');
          dim.style.cssText =
            `position:absolute;right:0;top:-18px;background:${agent.color};color:#090d16;font:700 9px/1.2 ui-monospace,monospace;padding:1px 5px;border-radius:3px;white-space:nowrap;`;
          dim.textContent = `${Math.round(r.width)}×${Math.round(r.height)} · ${target.propBadge}`;
          box.appendChild(dim);

          const hGuide = document.createElement('div');
          hGuide.style.cssText = `position:absolute;left:0;top:${top}px;width:100%;height:1px;border-top:1px dotted ${agent.color}66;pointer-events:none;`;
          overlay.appendChild(hGuide);
          overlay.appendChild(box);

          await sleep(Math.round(170 * speedMult));
          if (cancelTokenRef.current !== myToken) return;

          cursorEl.style.transform = `translate(${Math.round(left + r.width)}px, ${Math.round(top + r.height)}px)`;

          target.el.style.transition =
            'opacity 200ms ease, transform 220ms cubic-bezier(0.22,1,0.36,1)';
          target.el.style.opacity = save.origOpacity || '1';
          target.el.style.transform = save.origTransform || 'scale(1)';

          if (target.isText && save.origText) {
            const full = save.origText;
            const steps = Math.min(12, Math.max(4, Math.ceil(full.length / 4)));
            sfx.play('type');
            for (let s = 1; s <= steps; s++) {
              if (cancelTokenRef.current !== myToken) {
                target.el.textContent = full;
                return;
              }
              const cut = Math.ceil((full.length * s) / steps);
              target.el.textContent = full.slice(0, cut) + (s < steps ? '▍' : '');
              await sleep(Math.round(24 * speedMult));
            }
            target.el.textContent = full;
          } else {
            sfx.play('snap');
            await sleep(Math.round(110 * speedMult));
          }

          box.style.opacity = '0';
          hGuide.remove();
          window.setTimeout(() => box.remove(), 240);
          target.el.style.transition = save.origTransition || '';
        }
      })
    );

    if (cancelTokenRef.current === myToken) {
      await sleep(220);
      overlay.innerHTML = '';
      setSwarmStatus('idle');
      sfx.play('done');
    }
  }, [state.settings.swarmSpeed]);

  // Fetch preview HTML whenever target changes
  useEffect(() => {
    let cancelled = false;
    setLoadError('');
    onFetchPreviewHtml(state.activePreview)
      .then((html) => {
        if (cancelled) return;
        if (html) {
          setPreviewHtml(html);
        } else {
          setLoadError('Unable to load preview HTML.');
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [
    state.activePreview.kind,
    state.activePreview.value,
    state.activePreview.updatedAt,
    onFetchPreviewHtml,
  ]);

  // Mount parsed HTML into isolated Shadow DOM & launch Swarm Rebuild
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !previewHtml) return;

    if (!shadowRef.current) {
      shadowRef.current = host.attachShadow({ mode: 'open' });
    }
    const shadow = shadowRef.current;

    const parser = new DOMParser();
    const doc = parser.parseFromString(previewHtml, 'text/html');

    // Collect <style> blocks and rewrite body/html selectors to .pp-shadow-body
    const styleBlocks: string[] = [];
    doc.querySelectorAll('style').forEach((s) => {
      const css = (s.textContent || '')
        .replace(/\bbody\b/g, '.pp-shadow-body')
        .replace(/\bhtml\b/g, ':host');
      styleBlocks.push(css);
    });

    // Strip scripts for clean, safe rendering inside Shadow DOM
    doc.querySelectorAll('script').forEach((s) => s.remove());

    shadow.innerHTML = `<style>:host{display:block;min-height:100%;}\n${styleBlocks.join('\n')}</style><div class="pp-shadow-body">${doc.body ? doc.body.innerHTML : previewHtml}</div>`;

    const mode = state.activePreview.incremental ? 'incremental' : state.settings.swarmDefaultMode;
    const timer = window.setTimeout(() => {
      runSwarmRebuild(mode);
    }, 90);

    return () => {
      window.clearTimeout(timer);
      cancelTokenRef.current++;
    };
  }, [previewHtml, state.activePreview.incremental, state.settings.swarmDefaultMode, runSwarmRebuild]);

  useEffect(() => {
    if (replayNonce > 0) {
      runSwarmRebuild('full');
    }
  }, [replayNonce, runSwarmRebuild]);

  // Hover & click inspection inside Shadow DOM
  useEffect(() => {
    const host = hostRef.current;
    const wrap = canvasWrapRef.current;
    if (!host || !wrap) return;

    const handleMove = (e: MouseEvent) => {
      if (!inspectMode && !e.altKey) {
        setHoverRect(null);
        return;
      }
      const path = e.composedPath();
      const target = path.find(
        (n): n is HTMLElement =>
          n instanceof HTMLElement &&
          !n.classList.contains('pp-shadow-body') &&
          n !== host
      );
      if (!target) {
        setHoverRect(null);
        return;
      }
      const wrapRect = wrap.getBoundingClientRect();
      const r = target.getBoundingClientRect();
      setHoverRect({
        left: r.left - wrapRect.left + wrap.scrollLeft,
        top: r.top - wrapRect.top + wrap.scrollTop,
        width: r.width,
        height: r.height,
        label: `${getCssSelector(target)} (${Math.round(r.width)}×${Math.round(r.height)})`,
      });
    };

    const handleClick = (e: MouseEvent) => {
      if (!inspectMode && !e.altKey) return;
      const path = e.composedPath();
      const target = path.find(
        (n): n is HTMLElement =>
          n instanceof HTMLElement &&
          !n.classList.contains('pp-shadow-body') &&
          n !== host
      );
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      const r = target.getBoundingClientRect();
      const selector = getCssSelector(target);
      const text = (target.textContent || '').trim().slice(0, 120);
      const size = `${Math.round(r.width)}×${Math.round(r.height)}`;
      onSelectFeedback({
        label: `DOM: ${selector.slice(0, 32)}`,
        description: text ? `"${text.slice(0, 48)}" (${size})` : size,
        contextText: `[Powerpanel Web Element]\nTarget: ${state.activePreview.label}\nSelector: ${selector}\nSize: ${size}\nText: ${text}`,
        quickActionLabel: '⚡ 让 AI 调整此元素',
        quickPrompt: `请帮我优化页面 (${state.activePreview.label}) 中的元素 \`${selector}\`（当前文本: "${text.slice(0, 60)}"）。`,
      });
    };

    const handleLeave = () => setHoverRect(null);

    host.addEventListener('mousemove', handleMove);
    host.addEventListener('click', handleClick, true);
    host.addEventListener('mouseleave', handleLeave);
    return () => {
      host.removeEventListener('mousemove', handleMove);
      host.removeEventListener('click', handleClick, true);
      host.removeEventListener('mouseleave', handleLeave);
    };
  }, [inspectMode, onSelectFeedback, state.activePreview.label]);

  const handleLoad = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputVal.trim();
    if (!trimmed) {
      onSetPreview('demo', 'demo', false);
      return;
    }
    if (/^https?:\/\//i.test(trimmed)) {
      onSetPreview('url', trimmed, false);
    } else {
      onSetPreview('file', trimmed, false);
    }
  };

  return (
    <div className="pp-swarm">
      <form className="pp-swarm-bar" onSubmit={handleLoad}>
        <input
          className="pp-url-input"
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          placeholder="http://localhost:5173 或本地 .html 路径（留空显示 Demo）"
        />
        <button type="submit" className="pp-icon-btn">
          Load
        </button>
        <button
          type="button"
          className="pp-icon-btn"
          onClick={() => runSwarmRebuild('full')}
          title="全页 Swarm Rebuild"
        >
          ✦ Rebuild
        </button>
        <button
          type="button"
          className="pp-icon-btn"
          onClick={() => runSwarmRebuild('incremental')}
          title="增量局部 Swarm Rebuild"
        >
          Δ Diff
        </button>
        <button
          type="button"
          className={`pp-icon-btn ${inspectMode ? 'active' : ''}`}
          onClick={() => setInspectMode((v) => !v)}
          title="开启元素点选模式（平时按住 Alt+点击 也可直接选中）"
        >
          ⌖ Inspect
        </button>
        {swarmStatus === 'rebuilding' && (
          <span style={{ fontSize: 10, color: '#34d399', fontFamily: 'var(--pp-mono)' }}>
            SWARM ACTIVE
          </span>
        )}
      </form>

      <div className="pp-studio-frame-wrap">
        <div
          ref={canvasWrapRef}
          className="pp-studio-iframe"
          style={{ position: 'relative', overflow: 'auto' }}
        >
          {loadError ? (
            <div style={{ padding: 24, color: '#dc2626', fontSize: 12, fontFamily: 'var(--pp-mono)' }}>
              {loadError}
            </div>
          ) : (
            <div ref={hostRef} style={{ minHeight: '100%' }} />
          )}

          {/* Swarm Rebuild multiplayer cursor & guide overlay */}
          <div
            ref={overlayRef}
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              zIndex: 25,
            }}
          />

          {/* Element inspect highlight overlay */}
          {hoverRect && (
            <div
              style={{
                position: 'absolute',
                left: hoverRect.left,
                top: hoverRect.top,
                width: hoverRect.width,
                height: hoverRect.height,
                border: '2px solid #38bdf8',
                background: 'rgba(56, 189, 248, 0.14)',
                borderRadius: 4,
                pointerEvents: 'none',
                zIndex: 26,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: -20,
                  background: '#38bdf8',
                  color: '#090d16',
                  font: '700 10px/1.2 ui-monospace,monospace',
                  padding: '2px 6px',
                  borderRadius: 3,
                  whiteSpace: 'nowrap',
                }}
              >
                {hoverRect.label}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
