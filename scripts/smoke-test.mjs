import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const pluginDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'agy-powerpanel');
const testStateDir = path.join(pluginDir, '.state-test');
fs.rmSync(testStateDir, { recursive: true, force: true });

const srv = spawn(
  'node',
  [path.join(pluginDir, 'dist', 'mcp-server.mjs'), `--data-dir=${testStateDir}`],
  { stdio: ['pipe', 'pipe', 'pipe'] }
);

let buf = '';
const responses = new Map();
srv.stdout.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let idx;
  while ((idx = buf.indexOf('\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id != null) responses.set(msg.id, msg);
    } catch {
      // Ignore
    }
  }
});

function send(msg) {
  srv.stdin.write(`${JSON.stringify(msg)}\n`);
}

async function waitId(id) {
  for (let i = 0; i < 60; i++) {
    if (responses.has(id)) return responses.get(id);
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timeout waiting for RPC id ${id}`);
}

try {
  send({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'smoke', version: '1.0' },
    },
  });
  await waitId(1);
  send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });

  send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const toolsRes = await waitId(2);
  const openTool = toolsRes.result.tools.find((t) => t.name === 'open_powerpanel');

  send({
    jsonrpc: '2.0',
    id: 3,
    method: 'resources/read',
    params: { uri: 'ui://powerpanel/app.html' },
  });
  const resRead = await waitId(3);
  const content = resRead.result.contents[0];

  const hookProc = spawn('node', [path.join(pluginDir, 'dist', 'hook-collector.mjs')], {
    cwd: pluginDir,
    env: { ...process.env, PLUGIN_DATA: testStateDir },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let hookOut = '';
  hookProc.stdout.on('data', (d) => {
    hookOut += d.toString('utf8');
  });
  hookProc.stdin.end(
    JSON.stringify({
      hookEventName: 'PreToolUse',
      toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } },
    })
  );
  await new Promise((r) => hookProc.on('close', r));

  const serverInfo = JSON.parse(fs.readFileSync(path.join(testStateDir, 'server.json'), 'utf8'));
  const stateResp = await (await fetch(`http://127.0.0.1:${serverInfo.port}/state`)).json();
  const previewHtml = await (
    await fetch(`http://127.0.0.1:${serverInfo.port}/preview?kind=demo`)
  ).text();

  const summary = {
    toolFound: Boolean(openTool),
    entrypoint: openTool?._meta?.['com.google.antigravity/ui']?.entrypoints?.[0],
    resourceMime: content?.mimeType,
    resourceLen: content?.text?.length,
    csp: content?._meta?.ui?.csp,
    hookStdout: hookOut,
    liveModeAfterHook: stateResp.activeMode,
    liveCommand: stateResp.activeCommand?.commandLine,
    swarmInjected: previewHtml.includes('data-powerpanel-swarm="true"'),
  };

  console.log(JSON.stringify(summary, null, 2));

  if (
    !summary.toolFound ||
    summary.entrypoint?.type !== 'aux_pane' ||
    summary.resourceMime !== 'text/html;profile=mcp-app' ||
    summary.hookStdout !== '{}' ||
    summary.liveModeAfterHook !== 'terminal' ||
    !summary.swarmInjected
  ) {
    process.exitCode = 1;
  }
} finally {
  srv.kill();
  fs.rmSync(testStateDir, { recursive: true, force: true });
}
