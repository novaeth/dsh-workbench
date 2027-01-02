/**
 * 单语可缺的中英双语文本：市场索引、模块名等可选翻译字段共用这一形状。
 */
export type LocalizedText = {
  readonly zh?: string;
  readonly en?: string;
};

/**
 * 中英双语都齐的文本：审批详情、运行环境词表、发布文案等共用这一形状。
 */
export type LocalizedPair = {
  readonly zh: string;
  readonly en: string;
};
