import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { zh, type HostOs, type HostSurface } from '@dsh-workbench/shared';
import { PlatformSandboxNote, platformSandboxNoticeOf } from '../PlatformSandboxNote';

const t = ((key: string) => (zh as Record<string, string>)[key] ?? key) as never;

function hostOf(hostOs: HostOs, moduleCommandSandbox: boolean): HostSurface {
  return { hostOs, capabilities: { moduleCommandSandbox } } as unknown as HostSurface;
}

describe('模块面板 · Windows 平台例外那一行', () => {
  it('★ Windows + 例外生效：一行说明，审批不变也写清', () => {
    const html = renderToStaticMarkup(h(PlatformSandboxNote, { t, host: hostOf('win32', false) }));

    expect(html).toContain('Windows 上模块命令不使用文件沙箱；审批不变。');
  });

  it('★ 开关关掉（能力面仍受约束）就不写这一行', () => {
    expect(platformSandboxNoticeOf(hostOf('win32', true))).toBe(false);
    expect(renderToStaticMarkup(h(PlatformSandboxNote, { t, host: hostOf('win32', true) }))).toBe('');
  });

  it('macOS / Linux 与还没读到平台事实时都不写', () => {
    expect(platformSandboxNoticeOf(hostOf('darwin', true))).toBe(false);
    expect(platformSandboxNoticeOf(hostOf('linux', true))).toBe(false);
    expect(platformSandboxNoticeOf(undefined)).toBe(false);
    expect(renderToStaticMarkup(h(PlatformSandboxNote, { t, host: undefined }))).toBe('');
  });
});
