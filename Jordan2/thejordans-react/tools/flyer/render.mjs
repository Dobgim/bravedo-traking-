// Renders flyer.html to flyer PNG/JPG with headless Chrome (CDP).
//   node tools/flyer/render.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const page = pathToFileURL(path.join(here, 'flyer.build.html')).href;
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9500 + Math.floor(Math.random() * 300);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'flyer-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--allow-file-access-from-files', '--hide-scrollbars', 'about:blank']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 60 && !ws; i++) {
  await sleep(250);
  try {
    const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page');
    if (t) ws = new WebSocket(t.webSocketDebuggerUrl);
  } catch {}
}
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else events.forEach((f) => f(m)); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1350, deviceScaleFactor: 2, mobile: false });
const loaded = new Promise((r) => events.push((m) => m.method === 'Page.loadEventFired' && r()));
await send('Page.navigate', { url: page });
await loaded;
// wait for the web fonts (slow connections) and images
await send('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => true)', awaitPromise: true });
await sleep(1500);
const fonts = (await send('Runtime.evaluate', { expression: "[...document.fonts].filter(f => f.status === 'loaded').map(f => f.family).join(',')", returnByValue: true })).result.result.value;
console.log('fonts loaded:', fonts || '(none - fallback)');
const { result } = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1080, height: 1350, scale: 1 } });
const png = path.join(here, 'WorldBridgeXpress-Flyer.png');
fs.writeFileSync(png, Buffer.from(result.data, 'base64'));
const jpg = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92, clip: { x: 0, y: 0, width: 1080, height: 1350, scale: 1 } });
fs.writeFileSync(path.join(here, 'WorldBridgeXpress-Flyer.jpg'), Buffer.from(jpg.result.data, 'base64'));
console.log('written', png);
ws.close();
chrome.kill();
