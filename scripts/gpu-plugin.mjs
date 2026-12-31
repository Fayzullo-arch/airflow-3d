import { spawn } from 'node:child_process';

const ROUTE = '/__gpu', EVERY_MS = 1000, IDLE_MS = 6000, FIRST_MS = 4000;
const ARGS = ['--id=0', '--query-gpu=utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits', `--loop-ms=${EVERY_MS}`];

export function parseGpuLine(line) {
  const n = line.split(',').map((s) => Number(s.trim() || NaN));
  return n.length === 3 && n.every(Number.isFinite) && n[2] > 0 ? { loadPct: n[0], usedMB: n[1], totalMB: n[2] } : null;
}

export function gpuPlugin() {
  let child = null, latest = null, idle = null, waiting = [];
  const answer = (value) => { waiting.splice(0).forEach((fn) => fn(value)); };
  const stop = () => {
    clearTimeout(idle);
    child?.kill();
    child = null;
    latest = null;
    answer(null);
  };
  const start = () => {
    const mine = (child = spawn('nvidia-smi', ARGS, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }));
    let rest = '';
    mine.stdout.on('data', (chunk) => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) latest = parseGpuLine(line) ?? latest;
      if (child === mine && latest) answer(latest);
    });
    const ended = () => { if (child === mine) stop(); };
    mine.on('error', ended);
    mine.on('exit', ended);
  };
  const read = () => {
    clearTimeout(idle);
    idle = setTimeout(stop, IDLE_MS);
    if (!child) start();
    if (latest) return Promise.resolve(latest);
    return new Promise((resolve) => { waiting.push(resolve); setTimeout(() => resolve(null), FIRST_MS); });
  };
  const attach = (server) => {
    server.httpServer?.on('close', stop);
    process.on('exit', stop);
    server.middlewares.use(ROUTE, async (req, res) => {
      const value = req.method === 'GET' ? await read() : null;
      res.statusCode = value ? 200 : 503;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(value));
    });
  };
  return { name: 'airflow-gpu', configureServer: attach, configurePreviewServer: attach };
}
