import { writeFileSync } from 'node:fs';

const [port, expression, shot] = process.argv.slice(2);
const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = pages.find((p) => p.type === 'page' && p.url.includes('localhost:5173'));
if (!page) { console.log('NO_PAGE ' + pages.map((p) => p.url).join(' ')); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let id = 0;
const send = (method, params = {}) => new Promise((resolve) => {
  const my = ++id;
  const on = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id === my) { ws.removeEventListener('message', on); resolve(msg.result ?? msg.error); }
  };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: my, method, params }));
});
const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
console.log(typeof out.result?.value === 'string' ? out.result.value : JSON.stringify(out.result?.value ?? out));
if (shot) {
  await send('Page.bringToFront');
  const png = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(shot, Buffer.from(png.data, 'base64'));
  console.log('shot ' + shot);
}
ws.close();
