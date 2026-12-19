import { objectSchemaOf } from '../tools/tool-registry-guard';

export const RECORD_PREPARE_PARAMS = {
  type: 'object',
  properties: {
    unit: { type: 'string', description: '录制名称；默认 page；填已安装模块标识则用它。' },
    url: { type: 'string', description: '用户访问系统的入口地址，与已探明数据来源同域。' },
    doing: { type: 'string', description: '本次操作；默认「操作」（如发布 / 提交）。' },
    expect: objectSchemaOf(
      {
        method: { type: 'string', description: '要捕获的请求方法，如 POST（不填按写请求特征筛选）。' },
        urlContains: { type: 'string', description: 'URL 中必须包含的片段（不填不筛选）。' },
      },
      { additionalProperties: false, description: '要捕获哪条请求。' },
    ),
  },
  required: ['url'],
  additionalProperties: false,
} as const;

export const RECORD_READ_PARAMS = {
  type: 'object',
  properties: {
    waitMs: {
      type: 'integer',
      description: '等待用户按「结束录制」的毫秒数；默认 0 = 立即返回，上限 15 分钟。',
    },
  },
  additionalProperties: false,
} as const;

export const RECORD_STOP_PARAMS = {
  type: 'object',
  properties: {
    force: { type: 'boolean', description: '缺写请求、入参、出参、必填信息或未补录缺口时也结束。' },
    forceWhy: { type: 'string', description: '使用 force 的原因；会留痕。' },
  },
  additionalProperties: false,
} as const;
