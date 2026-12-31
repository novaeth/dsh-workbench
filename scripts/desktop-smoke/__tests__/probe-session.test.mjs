import { homedir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { bodyOf, connectCdp } from '../cdp-session.mjs';
import { parseProbeConfig } from '../probe-config.mjs';

class ScriptedSocket {
  constructor(handler, { autoOpen = true } = {}) {
    this.handler = handler;
    this.listeners = new Map();
    this.sent = [];
    if (autoOpen) {
      queueMicrotask(() => {
        this.emit('open', {});
      });
    }
  }

  addEventListener(type, listener, options = {}) {
    const list = this.listeners.get(type) ?? [];
    list.push({ listener, once: options.once === true });
    this.listeners.set(type, list);
  }

  emit(type, event) {
    const list = [...(this.listeners.get(type) ?? [])];
    for (const entry of list) {
      if (entry.once) this.remove(type, entry.listener);
      entry.listener(event);
    }
  }

  remove(type, listener) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((entry) => entry.listener !== listener),
    );
  }

  send(raw) {
    const message = JSON.parse(raw);
    this.sent.push(message);
    queueMicrotask(() => {
      this.handler(message, this);
    });
  }

  reply(id, result) {
    this.emit('message', { data: JSON.stringify({ id, result }) });
  }

  reject(id, error) {
    this.emit('message', { data: JSON.stringify({ id, error }) });
  }

  close() {
    this.emit('close', {});
  }
}

const echoHandler = (message, socket) => {
  if (message.method === 'Runtime.evaluate') {
    socket.reply(message.id, { result: { type: 'string', value: `eval:${message.params.expression}` } });
    return;
  }
  socket.reply(message.id, { result: {} });
};

describe('cdp-session', () => {
  it('connectCdp 等 open 后 send / evaluate 走 scripted transport', async () => {
    let socket;
    const session = await connectCdp('ws://scripted', {
      openSocket: (url) => {
        expect(url).toBe('ws://scripted');
        socket = new ScriptedSocket(echoHandler);
        return socket;
      },
    });
    expect(await session.evaluate('1 + 1')).toBe('eval:1 + 1');
    expect(socket.sent[0]).toEqual({
      id: 1,
      method: 'Runtime.evaluate',
      params: { expression: '1 + 1', returnByValue: true },
    });
    expect(await session.evaluate('document.title', { awaitPromise: true })).toBe('eval:document.title');
    expect(socket.sent[1].params).toEqual({ expression: 'document.title', returnByValue: true, awaitPromise: true });
    session.close();
  });

  it('bodyOf 把 Runtime.evaluate 结果还原成文本', async () => {
    const session = await connectCdp('ws://scripted', {
      openSocket: () =>
        new ScriptedSocket((message, socket) => {
          socket.reply(message.id, {
            result: { type: 'string', value: 'Workbench panel 示例' },
          });
        }),
    });
    expect(await bodyOf(session)).toBe('Workbench panel 示例');
    session.close();
  });

  it('协议错误转成 Error，pending 在 close 时全部拒绝', async () => {
    const session = await connectCdp('ws://scripted', {
      openSocket: () =>
        new ScriptedSocket((message, socket) => {
          if (message.method === 'Runtime.enable') {
            socket.reject(message.id, { message: 'not allowed' });
          }
        }),
    });
    await expect(session.send('Runtime.enable')).rejects.toThrow('not allowed');
    let socket;
    const closing = await connectCdp('ws://scripted', {
      openSocket: () => {
        socket = new ScriptedSocket(() => {});
        return socket;
      },
    });
    const pending = closing.send('Runtime.evaluate');
    setImmediate(() => {
      socket.close();
    });
    await expect(pending).rejects.toThrow('CDP 连接断了（页面重载或窗口关了）');
  });

  it('记录 console / exception / log 事件，忽略其他通知', async () => {
    let socket;
    const session = await connectCdp('ws://scripted', {
      openSocket: () => {
        socket = new ScriptedSocket(echoHandler);
        return socket;
      },
    });
    socket.emit('message', {
      data: JSON.stringify({ method: 'Runtime.consoleAPICalled', params: { type: 'log' } }),
    });
    socket.emit('message', {
      data: JSON.stringify({ method: 'Runtime.exceptionThrown', params: { exceptionDetails: {} } }),
    });
    socket.emit('message', {
      data: JSON.stringify({ method: 'Log.entryAdded', params: { entry: {} } }),
    });
    socket.emit('message', { data: JSON.stringify({ method: 'Network.requestWillBeSent', params: {} }) });
    expect(session.events().map((one) => one.method)).toEqual([
      'Runtime.consoleAPICalled',
      'Runtime.exceptionThrown',
      'Log.entryAdded',
    ]);
    session.close();
  });

  it('waitFor 轮询到真值返回，超时返回最后一次', async () => {
    const session = await connectCdp('ws://scripted', {
      openSocket: () => new ScriptedSocket(echoHandler),
    });
    let calls = 0;
    expect(
      await session.waitFor(() => {
        calls += 1;
        return calls >= 2 ? 'ready' : false;
      }, { waitMs: 200, intervalMs: 5 }),
    ).toBe('ready');
    expect(await session.waitFor(() => false, { waitMs: 20, intervalMs: 5 })).toBe(false);
    session.close();
  });

  it('openSocket 报错时 connectCdp 拒绝', async () => {
    await expect(
      connectCdp('ws://scripted', {
        openSocket: () => {
          const socket = new ScriptedSocket(echoHandler, { autoOpen: false });
          queueMicrotask(() => {
            socket.emit('error', new Error('refused'));
          });
          return socket;
        },
      }),
    ).rejects.toThrow('refused');
  });
});

describe('probe-config', () => {
  it('从 argv / env 解析全部开关、路径与预算', () => {
    const config = parseProbeConfig({
      argv: [
        'node',
        'cdp-probe.mjs',
        '9333',
        'desktop-mac.png',
        '--verify-only',
        '--expect-workbench',
        '--expect-diy-default',
        '--add-plugin=@demo/probe',
        '--expect-official',
      ],
      env: {
        DESKTOP_SMOKE_PLUGIN: '@env/plugin',
        DESKTOP_SMOKE_MODULE: 'module-x',
        DESKTOP_SMOKE_MARKET: 'market-x',
        DESKTOP_SMOKE_OUT: '/tmp/out',
        DESKTOP_SMOKE_DEADLINE_MS: '5000',
        DESKTOP_SMOKE_ALLOW_HTTP: '1',
        DESKTOP_WORKBENCH_SPEC: '@scope/workbench',
        DESKTOP_SMOKE_EXPECT_RUNNING_VERSION: ' 1.2.3 ',
        DESKTOP_SMOKE_EXTRA_PLUGIN: ' extra-plugin ',
        DESKTOP_SMOKE_CHROME: '/chrome',
        DESKTOP_SMOKE_EXTENSION: '/ext',
        RUNNER_TEMP: '/runner',
        DESKTOP_SMOKE_OPENCLI: '/opencli',
        DESKTOP_SMOKE_NODE_BIN: '/node',
        PATH: '/bin',
        DSH_HOME: '/dsh-home',
      },
      cwd: '/work',
      home: () => '/home',
    });
    expect(config.port).toBe('9333');
    expect(config.shot).toBe('desktop-mac.png');
    expect(config.prefix).toBe('desktop-mac');
    expect(config.verifyOnly).toBe(true);
    expect(config.expectWorkbench).toBe(true);
    expect(config.expectDiyDefault).toBe(true);
    expect(config.expectOfficialBoot).toBe(true);
    expect(config.installViaUi).toBe(false);
    expect(config.selfUpdateFlow).toBe(false);
    expect(config.disableWorkbenchFlow).toBe(false);
    expect(config.addPluginFlagged).toBe(true);
    expect(config.addPluginSpec).toBe('@demo/probe');
    expect(config.moduleName).toBe('module-x');
    expect(config.marketSource).toBe('market-x');
    expect(config.workbenchSpec).toBe('@scope/workbench');
    expect(config.expectedRunningVersion).toBe('1.2.3');
    expect(config.allowHttpPage).toBe(true);
    expect(config.outDir).toBe('/tmp/out');
    expect(config.outPath('a.png')).toBe(join('/tmp/out', 'a.png'));
    expect(config.probeLogFile).toBe(join('/tmp/out', 'desktop-mac-probe.log'));
    expect(config.dshHomeDir).toBe('/dsh-home');
    expect(config.profilePath).toBe(join('/dsh-home', 'profiles', 'desktop'));
    expect(config.extraPlugin).toBe('extra-plugin');
    expect(config.chromeBinary).toBe('/chrome');
    expect(config.chromeExtension).toBe('/ext');
    expect(config.runnerTemp).toBe('/runner');
    expect(config.opencliBin).toBe('/opencli');
    expect(config.nodeBin).toBe('/node');
    expect(config.envPath).toBe('/bin');
  });

  it('不传 argv / home 时按完整 process.argv 与 homedir 解析（真实 CLI 调用形状）', () => {
    const original = process.argv;
    process.argv = ['node', 'cdp-probe.mjs', '9333', 'desktop-cli.png', '--install-via-ui'];
    try {
      const config = parseProbeConfig({ env: {} });
      expect(config.port).toBe('9333');
      expect(config.shot).toBe('desktop-cli.png');
      expect(config.prefix).toBe('desktop-cli');
      expect(config.installViaUi).toBe(true);
      expect(config.dshHomeDir).toBe(join(homedir(), '.dsh'));
    } finally {
      process.argv = original;
    }
  });

  it('缺省值与 --add-plugin 单独给出时回退 DESKTOP_SMOKE_PLUGIN', () => {
    const config = parseProbeConfig({
      argv: ['node', 'cdp-probe.mjs', '9222', 'desktop-smoke.png', '--add-plugin', '--disable-workbench'],
      env: { DESKTOP_SMOKE_PLUGIN: ' @env/plugin ', USERPROFILE: 'C:/Users/me', DESKTOP_SMOKE_DEADLINE_MS: '7000' },
      cwd: '/work',
      home: () => '/unused',
    });
    expect(config.port).toBe('9222');
    expect(config.shot).toBe('desktop-smoke.png');
    expect(config.prefix).toBe('desktop-smoke');
    expect(config.addPluginFlagged).toBe(true);
    expect(config.addPluginSpec).toBe('@env/plugin');
    expect(config.disableWorkbenchFlow).toBe(true);
    expect(config.installViaUi).toBe(false);
    expect(config.outDir).toBe('/work');
    expect(config.probeLogFile).toBe(join('/work', 'desktop-smoke-probe.log'));
    expect(config.dshHomeDir).toBe(join('C:/Users/me', '.dsh'));
    expect(config.profilePath).toBe(join('C:/Users/me', '.dsh', 'profiles', 'desktop'));
    expect(config.chromeBinary).toBe('');
    expect(config.envPath).toBe('');
  });

  it('DSH_HOME 缺省落在 home()/.dsh，自定义 PROBE_LOG 生效', () => {
    const config = parseProbeConfig({
      argv: ['node', 'cdp-probe.mjs', '9226', 'shot.png', '--self-update'],
      env: { DESKTOP_SMOKE_PROBE_LOG: '/logs/probe.log' },
      cwd: '/work',
      home: () => '/Users/me',
    });
    expect(config.selfUpdateFlow).toBe(true);
    expect(config.dshHomeDir).toBe(join('/Users/me', '.dsh'));
    expect(config.probeLogFile).toBe('/logs/probe.log');
    expect(config.addPluginFlagged).toBe(false);
    expect(config.addPluginSpec).toBe('');
  });
});
