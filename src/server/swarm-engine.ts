export const SWARM_INJECT_SCRIPT = `
<script data-powerpanel-swarm="true">
(function() {
  if (window.__AGY_POWERPANEL_SWARM_INSTALLED__) return;
  window.__AGY_POWERPANEL_SWARM_INSTALLED__ = true;

  const AGENTS = [
    { name: 'Layout', color: '#38bdf8' },
    { name: 'Style', color: '#a78bfa' },
    { name: 'Copy', color: '#34d399' },
    { name: 'Motion', color: '#fbbf24' },
    { name: 'Polish', color: '#fb7185' }
  ];

  let inspectEnabled = false;
  let running = false;
  let cancelToken = 0;
  let hoverBox = null;
  let hoverLabel = null;

  function postParent(payload) {
    try {
      window.parent.postMessage(payload, '*');
    } catch {}
  }

  function getCssSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return '#' + el.id;
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 4) {
      let part = cur.tagName.toLowerCase();
      if (cur.classList && cur.classList.length > 0) {
        const cls = Array.from(cur.classList)
          .filter((c) => !c.startsWith('pp-'))
          .slice(0, 2)
          .join('.');
        if (cls) part += '.' + cls;
      }
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  function collectTargets() {
    const selectors = [
      'header', 'nav', 'h1', 'h2', 'h3', 'h4', 'p', 'button', 'a',
      'img', 'svg', 'input', 'textarea', 'article', 'section > div',
      '[class*="card"]', '[class*="badge"]', '[class*="hero"]', 'footer'
    ];
    const seen = new Set();
    const list = [];
    const vh = window.innerHeight || 800;

    for (const sel of selectors) {
      let nodes;
      try {
        nodes = document.querySelectorAll(sel);
      } catch {
        continue;
      }
      for (const el of nodes) {
        if (seen.has(el)) continue;
        if (el.closest('#pp-swarm-layer') || el.closest('#pp-inspect-layer')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 12 || rect.height < 10) continue;
        if (rect.top > vh * 1.6 || rect.bottom < -50) continue;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
        seen.add(el);
        list.push({
          el,
          rect,
          tag: el.tagName.toLowerCase(),
          isText: ['h1', 'h2', 'h3', 'h4', 'p', 'button', 'a'].includes(el.tagName.toLowerCase()) && el.children.length === 0 && (el.textContent || '').trim().length > 0,
          propBadge: buildPropBadge(el, style),
          fingerprint: getCssSelector(el) + '::' + (el.textContent || '').trim().slice(0, 32)
        });
      }
    }

    list.sort((a, b) => (a.rect.top - b.rect.top) || (a.rect.left - b.rect.left));
    return list.slice(0, 36);
  }

  function buildPropBadge(el, style) {
    const tag = el.tagName.toLowerCase();
    if (['h1', 'h2', 'h3', 'h4', 'p'].includes(tag)) {
      return style.fontWeight + ' · ' + style.fontSize;
    }
    if (style.borderRadius && style.borderRadius !== '0px') {
      return style.display + ' · r:' + style.borderRadius.split(' ')[0];
    }
    return style.display + ' · ' + Math.round(el.getBoundingClientRect().width) + 'px';
  }

  function createCursorEl(agent) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483646;pointer-events:none;transition:transform 260ms cubic-bezier(0.22,1,0.36,1);will-change:transform;';
    wrap.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,0.45))">' +
      '<path d="M4 3L20 11L12.5 13.5L9.5 21L4 3Z" fill="' + agent.color + '" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>' +
      '</svg>' +
      '<div style="position:absolute;left:14px;top:14px;background:' + agent.color + ';color:#090d16;font:700 10px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;padding:2px 6px;border-radius:999px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.35);">' +
      agent.name +
      '</div>';
    return wrap;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function runSwarmRebuild(mode) {
    const myToken = ++cancelToken;
    running = true;

    const existing = document.getElementById('pp-swarm-layer');
    if (existing) existing.remove();

    const allTargets = collectTargets();
    if (allTargets.length === 0) {
      running = false;
      return;
    }

    const prevSet = new Set(window.__PP_PREV_FINGERPRINTS__ || []);
    let targets = allTargets;
    if (mode === 'incremental' && prevSet.size > 0) {
      const changed = allTargets.filter((t) => !prevSet.has(t.fingerprint));
      if (changed.length > 0) targets = changed;
    }
    window.__PP_PREV_FINGERPRINTS__ = allTargets.map((t) => t.fingerprint);

    const layer = document.createElement('div');
    layer.id = 'pp-swarm-layer';
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483645;overflow:hidden;';
    document.body.appendChild(layer);

    // Hide targets and save original text for typewriter reveal
    const saved = targets.map((t) => {
      const origOpacity = t.el.style.opacity;
      const origTransform = t.el.style.transform;
      const origTransition = t.el.style.transition;
      const origText = t.isText ? t.el.textContent : null;
      t.el.style.transition = 'none';
      t.el.style.opacity = '0';
      t.el.style.transform = 'scale(0.96)';
      return { origOpacity, origTransform, origTransition, origText };
    });

    const cursorCount = Math.min(AGENTS.length, Math.max(2, Math.ceil(targets.length / 5)));
    const cursors = AGENTS.slice(0, cursorCount).map((agent, idx) => {
      const el = createCursorEl(agent);
      const startX = (window.innerWidth / (cursorCount + 1)) * (idx + 1);
      const startY = 24;
      el.style.transform = 'translate(' + startX + 'px,' + startY + 'px)';
      layer.appendChild(el);
      return { agent, el };
    });

    postParent({ type: 'powerpanel:swarm-status', status: 'rebuilding', count: targets.length, mode });

    // Distribute targets across cursors concurrently
    const buckets = Array.from({ length: cursorCount }, () => []);
    targets.forEach((t, i) => buckets[i % cursorCount].push({ target: t, save: saved[i] }));

    await Promise.all(
      buckets.map(async (bucket, cIdx) => {
        const { agent, el: cursorEl } = cursors[cIdx];
        await sleep(cIdx * 70);
        for (const item of bucket) {
          if (cancelToken !== myToken) return;
          const { target, save } = item;
          const rect = target.el.getBoundingClientRect();

          // Move cursor to top-left corner
          cursorEl.style.transform = 'translate(' + Math.round(rect.left) + 'px,' + Math.round(rect.top) + 'px)';

          // Draw bounding box + guides + dimension badge
          const box = document.createElement('div');
          box.style.cssText =
            'position:fixed;left:' + rect.left + 'px;top:' + rect.top + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px;' +
            'border:1.5px dashed ' + agent.color + ';border-radius:4px;background:' + agent.color + '14;box-sizing:border-box;transition:opacity 220ms ease;';

          const dim = document.createElement('div');
          dim.style.cssText =
            'position:absolute;right:0;top:-18px;background:' + agent.color + ';color:#090d16;font:600 9px/1.2 ui-monospace,monospace;padding:1px 5px;border-radius:3px;white-space:nowrap;';
          dim.textContent = Math.round(rect.width) + '×' + Math.round(rect.height) + ' · ' + target.propBadge;
          box.appendChild(dim);

          const hGuide = document.createElement('div');
          hGuide.style.cssText = 'position:fixed;left:0;top:' + rect.top + 'px;width:100vw;height:1px;border-top:1px dotted ' + agent.color + '55;';
          layer.appendChild(hGuide);
          layer.appendChild(box);

          await sleep(160);
          if (cancelToken !== myToken) return;

          // Sweep cursor to bottom-right
          cursorEl.style.transform = 'translate(' + Math.round(rect.left + rect.width) + 'px,' + Math.round(rect.top + rect.height) + 'px)';

          // Reveal element
          target.el.style.transition = 'opacity 180ms ease, transform 200ms cubic-bezier(0.22,1,0.36,1)';
          target.el.style.opacity = save.origOpacity || '1';
          target.el.style.transform = save.origTransform || 'scale(1)';

          if (target.isText && save.origText) {
            const full = save.origText;
            const steps = Math.min(12, Math.max(4, Math.ceil(full.length / 4)));
            postParent({ type: 'powerpanel:sfx', kind: 'type' });
            for (let s = 1; s <= steps; s++) {
              if (cancelToken !== myToken) {
                target.el.textContent = full;
                return;
              }
              const cut = Math.ceil((full.length * s) / steps);
              target.el.textContent = full.slice(0, cut) + (s < steps ? '▍' : '');
              await sleep(22);
            }
            target.el.textContent = full;
          } else {
            postParent({ type: 'powerpanel:sfx', kind: 'snap' });
            await sleep(110);
          }

          box.style.opacity = '0';
          hGuide.remove();
          setTimeout(() => box.remove(), 220);
          target.el.style.transition = save.origTransition || '';
        }
      })
    );

    if (cancelToken === myToken) {
      await sleep(220);
      layer.remove();
      running = false;
      postParent({ type: 'powerpanel:sfx', kind: 'done' });
      postParent({ type: 'powerpanel:swarm-status', status: 'idle', count: targets.length, mode });
    }
  }

  function ensureInspectOverlay() {
    if (hoverBox) return;
    const wrap = document.createElement('div');
    wrap.id = 'pp-inspect-layer';
    wrap.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    hoverBox = document.createElement('div');
    hoverBox.style.cssText = 'position:fixed;display:none;border:2px solid #38bdf8;background:rgba(56,189,248,0.12);border-radius:4px;box-sizing:border-box;transition:all 80ms ease;';
    hoverLabel = document.createElement('div');
    hoverLabel.style.cssText = 'position:absolute;left:0;top:-20px;background:#38bdf8;color:#090d16;font:700 10px/1.2 ui-monospace,monospace;padding:2px 6px;border-radius:3px;white-space:nowrap;';
    hoverBox.appendChild(hoverLabel);
    wrap.appendChild(hoverBox);
    document.body.appendChild(wrap);
  }

  document.addEventListener('mousemove', (e) => {
    if (!inspectEnabled && !e.altKey) {
      if (hoverBox) hoverBox.style.display = 'none';
      return;
    }
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el.closest('#pp-inspect-layer') || el.closest('#pp-swarm-layer')) return;
    ensureInspectOverlay();
    const r = el.getBoundingClientRect();
    hoverBox.style.display = 'block';
    hoverBox.style.left = r.left + 'px';
    hoverBox.style.top = r.top + 'px';
    hoverBox.style.width = r.width + 'px';
    hoverBox.style.height = r.height + 'px';
    hoverLabel.textContent = getCssSelector(el) + ' (' + Math.round(r.width) + '×' + Math.round(r.height) + ')';
  }, true);

  document.addEventListener('click', (e) => {
    if (!inspectEnabled && !e.altKey) return;
    const el = e.target;
    if (!el || !(el instanceof Element)) return;
    e.preventDefault();
    e.stopPropagation();
    const r = el.getBoundingClientRect();
    postParent({
      type: 'powerpanel:element-selected',
      selector: getCssSelector(el),
      tagName: el.tagName.toLowerCase(),
      text: (el.textContent || '').trim().slice(0, 120),
      width: Math.round(r.width),
      height: Math.round(r.height),
    });
  }, true);

  window.addEventListener('message', (e) => {
    const data = e.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'powerpanel:swarm-rebuild') {
      runSwarmRebuild(data.mode === 'incremental' ? 'incremental' : 'full');
    } else if (data.type === 'powerpanel:set-inspect') {
      inspectEnabled = Boolean(data.enabled);
      if (!inspectEnabled && hoverBox) hoverBox.style.display = 'none';
    }
  });

  if (document.readyState === 'complete') {
    setTimeout(() => runSwarmRebuild('full'), 120);
  } else {
    window.addEventListener('load', () => setTimeout(() => runSwarmRebuild('full'), 120));
  }
})();
</script>
`;

export const DEMO_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Agy Powerpanel — Swarm Canvas Demo</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      padding: 28px 24px 40px;
      line-height: 1.5;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 28px;
      padding-bottom: 14px;
      border-bottom: 1px solid #e2e8f0;
    }
    .brand { font-weight: 800; font-size: 15px; letter-spacing: -0.02em; display: flex; align-items: center; gap: 8px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: linear-gradient(135deg, #10b981, #38bdf8); display: inline-block; }
    nav { display: flex; gap: 14px; font-size: 12px; color: #475569; }
    nav a { text-decoration: none; color: inherit; font-weight: 500; }
    .hero {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
      color: #f8fafc;
      border-radius: 16px;
      padding: 26px 24px;
      margin-bottom: 22px;
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.14);
    }
    .badge {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #34d399;
      background: rgba(52, 211, 153, 0.14);
      padding: 4px 10px;
      border-radius: 999px;
      margin-bottom: 12px;
    }
    h1 { font-size: 24px; font-weight: 800; letter-spacing: -0.03em; margin-bottom: 10px; }
    .hero p { font-size: 13px; color: #cbd5e1; max-width: 480px; margin-bottom: 18px; }
    .actions { display: flex; gap: 10px; }
    button.primary {
      background: #38bdf8;
      color: #082f49;
      border: none;
      padding: 9px 16px;
      border-radius: 9px;
      font-weight: 700;
      font-size: 12px;
      cursor: pointer;
    }
    button.ghost {
      background: rgba(255,255,255,0.08);
      color: #f1f5f9;
      border: 1px solid rgba(255,255,255,0.16);
      padding: 9px 16px;
      border-radius: 9px;
      font-weight: 600;
      font-size: 12px;
      cursor: pointer;
    }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 16px;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);
    }
    .card h3 { font-size: 13px; font-weight: 700; margin-bottom: 6px; color: #0f172a; }
    .card p { font-size: 12px; color: #64748b; }
  </style>
</head>
<body>
  <header>
    <div class="brand"><span class="dot"></span>Agy Powerpanel</div>
    <nav>
      <a href="#telemetry">Telemetry</a>
      <a href="#ide">IDE</a>
      <a href="#swarm">Swarm</a>
    </nav>
  </header>
  <section class="hero">
    <span class="badge">Live Swarm Rebuild</span>
    <h1>Watch AI assemble your UI element by element.</h1>
    <p>When Antigravity writes HTML or starts a local dev server, multiplayer AI cursors reconstruct the live DOM right inside your side pane.</p>
    <div class="actions">
      <button class="primary">Inspect Any Element</button>
      <button class="ghost">Replay Animation</button>
    </div>
  </section>
  <div class="grid">
    <article class="card">
      <h3>Zero-Token Hooks</h3>
      <p>Captures commands, edits, and thinking states automatically via Antigravity lifecycle hooks.</p>
    </article>
    <article class="card">
      <h3>Click-to-Feedback</h3>
      <p>Toggle Inspect mode and click any component to attach it straight to your chat composer.</p>
    </article>
    <article class="card">
      <h3>Incremental Diffs</h3>
      <p>Subsequent edits animate only newly added or changed DOM nodes in place.</p>
    </article>
  </div>
</body>
</html>`;
