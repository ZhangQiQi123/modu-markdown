// 通过 CDP 连接 Electron：收集报错 + 执行脚本 + 截图
const fs = require('fs');

const port = process.env.PORT || 9333;
const out = process.argv[2] || '/tmp/shot.png';
const waitMs = Number(process.argv[3] || 1500);
const evalJs = process.argv[4] || '';

(async () => {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find((t) => t.type === 'page' && !t.url.startsWith('devtools://'));
  if (!target) { console.error('no page target'); process.exit(1); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const logs = [];

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      logs.push('EXCEPTION: ' + JSON.stringify(msg.params.exceptionDetails.text || msg.params.exceptionDetails));
    }
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      logs.push(`console.${msg.params.type}: ` + msg.params.args.map((a) => a.value || a.description || a.type).join(' '));
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      logs.push('LOG: ' + msg.params.entry.text);
    }
  });

  await new Promise((r) => ws.addEventListener('open', r));
  await send('Runtime.enable');
  await send('Log.enable');
  await new Promise((r) => setTimeout(r, waitMs));

  console.log('url:', target.url);

  if (evalJs) {
    const res = await send('Runtime.evaluate', { expression: evalJs, awaitPromise: true, returnByValue: true });
    const value = res.result && res.result.value;
    if (process.env.EVAL_OUT && typeof value === 'string') { fs.writeFileSync(process.env.EVAL_OUT, value); console.log('eval-out ->', process.env.EVAL_OUT, value.length); }
    else console.log('eval:', JSON.stringify(value));
    await new Promise((r) => setTimeout(r, 700));
  }

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log('saved', out, fs.statSync(out).size);
  console.log('errors:', logs.length ? logs : 'none');
  ws.close();
  process.exit(0);
})();
