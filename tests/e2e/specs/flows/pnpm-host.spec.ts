import { test, expect } from '../../fixtures/index.js';

interface PreflightStep {
  readonly id?: string;
  readonly status?: string;
  readonly detail?: string;
  readonly log?: readonly string[];
}

interface PreflightPayload {
  readonly phase?: string;
  readonly steps?: readonly PreflightStep[];
}

async function readPreflight(page: import('@playwright/test').Page): Promise<PreflightPayload> {
  return page.evaluate(async (): Promise<PreflightPayload> => {
    const response = await fetch('/workbench/api/preflight');
    return (await response.json()) as PreflightPayload;
  });
}

test('宿主 pnpm 检测 / Desktop 必须选到自带 pnpm，不能退到本地兜底', async ({ runtime, appPage }) => {
  test.setTimeout(120_000);
  if (runtime.target !== 'desktop') {
    await appPage.goto(runtime.baseUrl, { waitUntil: 'domcontentloaded' });
  }
  let toolchain: PreflightStep | undefined;
  await expect
    .poll(
      async () => {
        const payload = await readPreflight(appPage);
        toolchain = payload.steps?.find((step) => step.id === 'toolchain');
        return toolchain?.detail ?? '';
      },
      { timeout: 60_000 },
    )
    .toMatch(/pnpm \d+\.\d+\.\d+/);
  if (toolchain === undefined) throw new Error('preflight 里没有 toolchain 步骤');
  expect(toolchain.status).toBe('ok');
  const log = (toolchain.log ?? []).join('\n');
  if (runtime.target === 'desktop') {
    expect(log).toContain('deployment=desktop');
    expect(log).not.toContain('bundled pnpm=（找不到）');
    expect(toolchain.detail).toContain('（Desktop 自带）');
    expect(toolchain.detail).not.toContain('（本地）');
    return;
  }
  expect(log).toContain('deployment=host');
});
