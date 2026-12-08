import type { Page } from '@playwright/test';

export interface SceneDetail {
  readonly unit: string;
  readonly id: string;
}

export interface SceneInfo {
  readonly id: string;
  readonly label: string;
  readonly note?: string;
  readonly group: string;
  readonly detail?: SceneDetail | null;
}

export interface ConsoleMessage {
  readonly kind: 'console' | 'pageerror';
  readonly text: string;
  readonly location?: string;
}

export interface SceneExpectation {
  readonly run?: (page: Page) => Promise<void>;
  readonly skip?: string;
  readonly allowConsole?: readonly RegExp[];
  readonly timeout?: number;
}

export interface E2ERuntime {
  readonly target: 'web' | 'attach' | 'desktop';
  readonly baseUrl: string;
  readonly token?: string;
  readonly storageState?: string;
  readonly cdpUrl?: string;
  readonly chromeExecutable?: string;
  readonly managedPid?: number;
  readonly logFile?: string;
}
