import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { expectBodyNotText, expectBodyText } from '../lib/verify.js';

function long(...texts: readonly string[]) {
  return async (page: Page): Promise<void> => {
    for (const text of texts) await expectBodyText(page, text, 10_000);
  };
}

export const LONG_TASK_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'long-task-all': { run: long('确认部署到生产', '灰度看板', '部署官网') },
  'long-task-bare-need': { run: long('只有标题的干预', '只有动作的干预', '去发布台处理') },
  'long-task-detail-gone': { run: long('发布 1.5.7', '2 分') },
  'long-task-empty': {
    run: async (page) => {
      await long('工作台面板')(page);
      await expectBodyNotText(page, '发布 1.5.7');
    },
  },
  'long-task-failed': { run: long('构建失败：镜像层超时', '1/7') },
  'long-task-list-stress': { run: long('全量扫描', 'release/1.5.7-build.42') },
  'long-task-multi-workspace': { run: long('工作区 A', '工作区 B') },
  'long-task-needs-human': { run: long('去处理', '4/7') },
  'long-task-needs-login': { run: long('登录发布台', '打开登录页', '我已处理') },
  'long-task-ok': { run: long('发布 1.5.7', '2 分') },
  'long-task-ok-seen': { run: long('发布 1.5.7', '2 分') },
  'long-task-overflow': { run: long('产出很多的一趟', '6/7') },
  'long-task-retry-skip': { run: long('重试发布', '目标仓库拒绝这次推送', '10 分') },
  'long-task-running': { run: long('发布 1.5.7', '灰度发布', '3/7') },
  'long-task-stopped': { run: long('构建镜像') },
  'long-task-stopping': { run: long('正在结束任务…') },
  'long-task-stress': { run: long('13/20', '全量扫描') },
  'long-task-tree': { run: long('发布 1.6.0', '灰度切流', '5/9') },
  'long-task-unstoppable': { run: long('灰度发布', '3/7') },
};
