import { systemTimers } from '../../packages/shared/src/lib/timers.ts';
import fs from 'node:fs';

export function webSocketTransport(url, { WebSocketImpl = WebSocket } = {}) {
  return new WebSocketImpl(url);
}

export async function connectCdp(wsUrl, { openSocket = webSocketTransport, timeoutMs = 20_000 } = {}) {
  const socket = openSocket(wsUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  const timers = new Map();
  const events = [];
  const settle = (id, work) => {
    const waiter = pending.get(id);
    pending.delete(id);
    const timer = timers.get(id);
    timers.delete(id);
    if (timer !== undefined) systemTimers.clearTimeout(timer);
    if (waiter !== undefined) work(waiter);
  };
  socket.addEventListener('message', (event) => {
    const data = JSON.parse(event.data);
    if (data.id === undefined) {
      if (['Runtime.consoleAPICalled', 'Runtime.exceptionThrown', 'Log.entryAdded'].includes(data.method)) {
        if (events.length < 300) events.push({ method: data.method, params: data.params });
      }
      return;
    }
    settle(data.id, (waiter) => {
      if (data.error !== undefined) waiter.reject(new Error(JSON.stringify(data.error)));
      else waiter.resolve(data.result);
    });
  });
  socket.addEventListener('close', () => {
    for (const id of [...pending.keys()]) {
      settle(id, (waiter) => waiter.reject(new Error('CDP 连接断了（页面重载或窗口关了）')));
    }
  });
  const send = (method, params = {}) => {
    const id = nextId++;
    const reply = new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
    });
    const timer = systemTimers.setTimeout(() => {
      settle(id, (waiter) => waiter.reject(new Error(`CDP ${method} 20 秒没回（页面可能正在重载）`)));
    }, timeoutMs);
    timers.set(id, timer);
    socket.send(JSON.stringify({ id, method, params }));
    return reply;
  };
  const evaluate = async (expression, options = {}) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, ...options });
    return result?.result?.value;
  };
  const waitFor = async (predicate, { waitMs = 0, intervalMs = 1000 } = {}) => {
    const until = Date.now() + waitMs;
    let last;
    while (Date.now() < until) {
      last = await predicate();
      if (last !== undefined && last !== false) return last;
      await new Promise((resolve) => {
        systemTimers.setTimeout(resolve, intervalMs);
      });
    }
    return last;
  };
  return { send, evaluate, waitFor, close: () => socket.close(), events: () => events };
}

export async function bodyOf(probe, cdp) {
  try {
    const result = await cdp.send('Runtime.evaluate', {
      expression: '(document.body.innerText || document.body.textContent || "")',
      returnByValue: true,
    });
    return result.result?.value ?? '';
  } catch (error) {
    probe.log(`body 读不到（页面在重载？）：${String(error?.message ?? error)}`);
    return '';
  }
}

export async function preflightOf(probe, cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: `fetch('/workbench/api/preflight').then((r) => r.json()).then((value) => JSON.stringify(value)).catch(() => '')`,
    awaitPromise: true,
    returnByValue: true,
  });
  const raw = result.result?.value ?? '';
  try {
    return JSON.parse(raw);
  } catch (error) {
    probe.log(`preflight 读不出来：${String(error?.message ?? error)}`);
    return null;
  }
}

export async function capture(probe, cdp, file) {
  const target = probe.outPath(file);
  try {
    const image = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(target, Buffer.from(image.data, 'base64'));
    probe.log(`SHOT ${target} (${fs.statSync(target).size} bytes)`);
    return target;
  } catch (error) {
    probe.log(`SHOT 失败（证据少一张，不影响判定）：${String(error?.message ?? error)}`);
    return undefined;
  }
}
