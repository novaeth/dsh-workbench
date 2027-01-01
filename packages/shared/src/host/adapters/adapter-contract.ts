import { messageOf } from '../../contract/guards.js';
import type { DshHostContext } from '../../api/dsh.js';
import type { AdapterSet } from './adapters.js';
import { validateAdapterSet } from './adapter-set.js';
import { BROWSER_TOOL_KINDS } from './browser-bridge.js';
import { browserBridgeCapabilitiesOf, browserBridgeOfAdapter } from './adapter-capabilities.js';
import {
  ADAPTER_CAPABILITY_KEYS,
  MODULE_TEXT_METHODS,
  PROFILE_TERM_KEYS,
  REQUIRED_ADAPTER_MEMBERS,
  RUNTIME_STATUS_SOURCES,
  requiredAdapterMethodsOf,
} from './adapter-shape.js';

function isNonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

export function adapterContractGaps(set: AdapterSet, ctx: DshHostContext): readonly string[] {
  const gaps: string[] = [];
  const validated = validateAdapterSet(set, '契约');
  if (!validated.ok) {
    gaps.push(`成员不全：${validated.detail}`);
    return gaps;
  }

  const missingCore = REQUIRED_ADAPTER_MEMBERS.filter((member) => {
    const part = (set as unknown as Record<string, unknown>)[member];
    return typeof part !== 'object' || part === null;
  });
  if (missingCore.length > 0) {
    gaps.push(`核心成员不全：少了 ${missingCore.join(' / ')}`);
    return gaps;
  }

  if (!Number.isInteger(set.apiVersion) || set.apiVersion < 1) {
    gaps.push(`apiVersion 不是正整数：${String(set.apiVersion)}`);
  }

  const capabilities = set.runtime.capabilities(ctx);
  for (const key of ADAPTER_CAPABILITY_KEYS) {
    if (typeof capabilities[key] !== 'boolean') gaps.push(`capabilities.${key} 不是布尔值`);
  }
  if (capabilities.console) {
    if (set.probe === undefined) gaps.push('runtime.capabilities().console 为真，但没给 probe 端口');
  } else if (set.probe !== undefined) {
    gaps.push('runtime.capabilities().console 为假，不该给 probe 端口（空桩不算声明）');
  }
  if (capabilities.pluginMarket) {
    if (set.plugins === undefined) gaps.push('runtime.capabilities().pluginMarket 为真，但没给 plugins 端口');
  } else if (set.plugins !== undefined) {
    gaps.push('runtime.capabilities().pluginMarket 为假，不该给 plugins 端口（空桩不算声明）');
  }
  const bridge = browserBridgeOfAdapter(set, ctx);
  if (capabilities.browserBridge && bridge === undefined) {
    gaps.push('runtime.capabilities().browserBridge 为真，但没给浏览器桥端口（AdapterSet.browserBridge 或 runtime.browserBridge(ctx)）');
  }
  if (bridge !== undefined) {
    if (typeof bridge.run !== 'function') gaps.push('browserBridge.run 不是函数');
    if (typeof bridge.tools !== 'function') {
      gaps.push('browserBridge.tools 不是函数');
    } else if (browserBridgeCapabilitiesOf(bridge).tools) {
      const faces = bridge.tools();
      for (const kind of BROWSER_TOOL_KINDS) {
        const face = faces.find((one) => one.kind === kind);
        if (face === undefined) gaps.push(`browserBridge.tools() 缺 ${kind} 的参数说明`);
        else if (!isNonEmptyString(face.argsHelp)) {
          gaps.push(`browserBridge.tools() 的 ${kind} 没有参数说明`);
        }
      }
    }
  }

  if (typeof set.runtime.profile === 'function') {
    const profile = set.runtime.profile(ctx);
    if (!isNonEmptyString(profile?.label)) gaps.push('runtime.profile().label 不是非空字符串');
    for (const key of PROFILE_TERM_KEYS) {
      const text = profile?.terms?.[key];
      if (!isNonEmptyString(text?.zh) || !isNonEmptyString(text?.en)) {
        gaps.push(`runtime.profile().terms.${key} 要给 zh / en 两份非空文案`);
      }
    }
    if (!isNonEmptyString(profile?.installHint?.zh) || !isNonEmptyString(profile?.installHint?.en)) {
      gaps.push('runtime.profile().installHint 要给 zh / en 两份非空文案');
    }
    if (profile?.brandIcon !== undefined && !isNonEmptyString(profile.brandIcon)) {
      gaps.push('runtime.profile().brandIcon 给了但不是非空字符串');
    }
  }

  if (typeof set.runtime.commandSurface === 'function') {
    const surface = set.runtime.commandSurface(ctx);
    if (surface !== undefined) {
      if (!isNonEmptyString(surface.name)) gaps.push('runtime.commandSurface().name 不是非空字符串');
      if (!isNonEmptyString(surface.pluginPrefix)) {
        gaps.push('runtime.commandSurface().pluginPrefix 不是非空字符串');
      }
      if (typeof surface.invoke !== 'function') gaps.push('runtime.commandSurface().invoke 不是函数');
      else if (!isNonEmptyString(surface.invoke('site', 'command'))) {
        gaps.push('runtime.commandSurface().invoke(site, command) 拼不出非空命令行');
      }
      if (typeof surface.help !== 'function') gaps.push('runtime.commandSurface().help 不是函数');
      else if (!isNonEmptyString(surface.help('site'))) {
        gaps.push('runtime.commandSurface().help(site) 拼不出非空提示');
      }
    }
  }

  const health = set.runtime.health(ctx);
  const commands = set.runtime.commands(ctx);
  for (const [name, status] of Object.entries(health)) {
    if (!isNonEmptyString(status?.command)) gaps.push(`health['${name}'].command 不是非空字符串`);
    if (!RUNTIME_STATUS_SOURCES.includes(status?.source)) gaps.push(`health['${name}'].source 不是已知来源`);
  }
  for (const name of Object.keys(commands)) {
    if (health[name] === undefined) gaps.push(`commands 里的 ${name} 在 health 里没有对应条目`);
    else if (!isNonEmptyString(commands[name])) gaps.push(`commands['${name}'] 不是非空字符串`);
  }

  for (const method of requiredAdapterMethodsOf('data', set.apiVersion)) {
    if (typeof (set.data as unknown as Record<string, unknown>)[method] !== 'function') {
      gaps.push(`data.${method} 不是函数`);
    }
  }

  const modules = set.supply.modules;
  if (!isNonEmptyString(modules.isolatedRoot())) gaps.push('supply.modules.isolatedRoot() 不是非空字符串');
  for (const method of MODULE_TEXT_METHODS) {
    const given = modules[method];
    if (given === undefined || isNonEmptyString(given())) continue;
    gaps.push(
      method === 'runtimeInstallCommand'
        ? `supply.modules.${method}() 给了但不是非空字符串`
        : `supply.modules.${method}() 给了但不是非空字符串（${method}）`,
    );
  }

  return gaps;
}

export function adapterContractProblems(set: AdapterSet, ctx: DshHostContext): readonly string[] {
  const problems: string[] = [];
  try {
    problems.push(...adapterContractGaps(set, ctx));
  } catch (error) {
    problems.push(`检查适配器契约时抛错：${messageOf(error)}`);
  }
  return problems;
}
