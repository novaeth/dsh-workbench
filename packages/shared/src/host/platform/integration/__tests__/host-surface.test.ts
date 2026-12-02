import { describe, expect, it } from 'vitest';
import { hostSurface, profileNameOf } from '../host-surface.js';

describe('hostSurface', () => {
  it('文件管理器按宿主能力给语义值', () => {
    expect(hostSurface({ platform: 'darwin' }).capabilities.fileManager).toBe('finder');
    expect(hostSurface({ platform: 'win32' }).capabilities.fileManager).toBe('explorer');
    expect(hostSurface({ platform: 'linux' }).capabilities.fileManager).toBe('none');
  });

  it('profile 名从路径尾段归一', () => {
    expect(profileNameOf('/home/me/.dsh/Workbench')).toBe('workbench');
    expect(profileNameOf('C:\\dsh\\desktop')).toBe('desktop');
    expect(profileNameOf('other')).toBe('other');
  });

  it('★ Windows 上模块命令不开文件沙箱；开关关掉就回到受约束', () => {
    expect(hostSurface({ platform: 'win32', windowsModuleSandbox: true }).capabilities.moduleCommandSandbox).toBe(false);
    expect(hostSurface({ platform: 'win32', windowsModuleSandbox: false }).capabilities.moduleCommandSandbox).toBe(true);
    expect(hostSurface({ platform: 'darwin', windowsModuleSandbox: true }).capabilities.moduleCommandSandbox).toBe(true);
  });
});
