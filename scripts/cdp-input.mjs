import { readFileSync, writeFileSync } from 'node:fs';

const [port, file, shot] = process.argv.slice(2);
const steps = JSON.parse(readFileSync(file, 'utf8'));
const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = pages.find((p) => p.type === 'page' && p.url.includes('localhost:5173'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let id = 0;
const send = (method, params = {}) => new Promise((resolve) => {
  const my = ++id;
  const on = (event) => { const msg = JSON.parse(event.data); if (msg.id === my) { ws.removeEventListener('message', on); resolve(msg.result ?? msg.error); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: my, method, params }));
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (const s of steps) {
  if (s.eval) { const out = await send('Runtime.evaluate', { expression: s.eval, returnByValue: true, awaitPromise: true }); if (s.print) console.log(JSON.stringify(out.result?.value ?? out)); continue; }
  if (s.wait) { await wait(s.wait); continue; }
  if (s.drag) {
    const [x0, y0, x1, y1] = s.drag, n = 12, button = s.button ?? 'left', buttons = { left: 1, right: 2, middle: 4 }[button];
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0 });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button, buttons, clickCount: 1 });
    for (let k = 1; k <= n; k++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + ((x1 - x0) * k) / n, y: y0 + ((y1 - y0) * k) / n, button, buttons }); await wait(16); }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button, buttons: 0, clickCount: 1 });
    continue;
  }
  if (s.click) {
    const [x, y] = s.click;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  }
}
if (shot) {
  const png = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(shot, Buffer.from(png.data, 'base64'));
  console.log('shot ' + shot);
}
ws.close();
